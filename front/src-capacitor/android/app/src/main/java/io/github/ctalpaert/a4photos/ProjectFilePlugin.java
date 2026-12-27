package io.github.ctalpaert.a4photos;

import android.app.Activity;
import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.content.UriPermission;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.os.Process;
import android.print.PrintAttributes;
import android.print.PrintJob;
import android.print.PrintManager;
import android.provider.DocumentsContract;
import android.provider.OpenableColumns;
import android.system.ErrnoException;
import android.system.OsConstants;
import android.util.Base64;
import androidx.activity.result.ActivityResult;
import androidx.lifecycle.Lifecycle;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileNotFoundException;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.HashSet;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.RejectedExecutionException;

/**
 * Opens and saves the documents of the app (.a4p) where the user chooses, through the
 * system dialogs of the Storage Access Framework: no storage permission, and Drive or
 * a USB key are as good as Downloads. The permission on a chosen document is persisted,
 * so that "Save" writes back to it without a dialog, also after a restart.
 *
 * A document can weigh hundreds of megabytes and the bridge only carries strings:
 * - reading: the document is copied into the app cache and the web view fetches the copy;
 * - writing: the web side sends base64 chunks, gathered in a temp file of the app cache
 *   which is copied over the document at the end. A save that fails while the chunks
 *   cross the bridge therefore leaves the previous content of the document alone. The
 *   last copy is not atomic (see copyToDocument): a failure there, or the process dying,
 *   leaves the document cut short, which is why the web side takes any save that failed
 *   for a document that is in no file.
 *
 * The same sessions carry the PDF of an export (a document created with its type, on
 * which nothing is persisted) and of a print: a "cache" session has no document, and
 * its file is handed to the system print dialog (printWritten, PdfPrintAdapter).
 */
@CapacitorPlugin(name = "ProjectFile")
public class ProjectFilePlugin extends Plugin {

    /** Everything this plugin writes in the cache is here, and is swept when it loads. */
    private static final String CACHE_DIR = "project-files";
    /**
     * The files of the cache sessions. Apart from the others: one that is being printed
     * belongs to its PdfPrintAdapter until the print job ends, or until the activity is
     * destroyed (handleOnDestroy), and the sweep leaves it alone meanwhile.
     */
    private static final String PRINT_DIR = "print-jobs";
    private static final String DEFAULT_TYPE = "application/octet-stream";
    private static final int COPY_BUFFER = 256 * 1024;
    private static final int READ_WRITE = Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION;

    /**
     * A save in progress: chunks are appended to `temp`, which `finishWrite` copies to `uri`.
     * Without a uri, a cache session: `temp` is the whole point, and `printWritten` takes it.
     */
    private static final class WriteSession {

        final String id = UUID.randomUUID().toString();
        final Uri uri;
        final File temp;
        OutputStream out;
        /** The copy to the document has started: the session is no longer anybody else's. */
        boolean finishing;

        WriteSession(Uri uri, File temp) {
            this.uri = uri;
            this.temp = temp;
        }
    }

    /** A file waiting for the print dialog, which only an activity in front can show. */
    private static final class PendingPrint {

        final PluginCall call;
        final File file;
        final String jobName;
        final int pageCount;
        /** The pages are all landscape: the dialog opens with the paper turned. */
        final boolean landscape;

        PendingPrint(PluginCall call, File file, String jobName, int pageCount, boolean landscape) {
            this.call = call;
            this.file = file;
            this.jobName = jobName;
            this.pageCount = pageCount;
            this.landscape = landscape;
        }
    }

    /** Thrown inside the plugin to carry a reject code. */
    private static final class CodedException extends Exception {

        final String code;

        CodedException(String code, String message, Throwable cause) {
            super(message, cause);
            this.code = code;
        }
    }

    /** Guards the three fields below: methods run on the plugin thread, results on the main one, copies on the executor. */
    private final Object lock = new Object();
    private boolean dialogOpen;
    private WriteSession session;
    /**
     * Documents the "save" dialog has just created, still empty: the only ones `abortWrite`
     * may delete. The dialog can also return a document that existed (the user chose to
     * replace it), and that one must survive a save that fails.
     */
    private final Set<String> createdEmpty = new HashSet<>();
    /**
     * Documents that existed, chosen in the "save" dialog to be replaced, on which the app
     * held no permission before: a save that fails gives back the one the dialog brought.
     */
    private final Set<String> grantedForSave = new HashSet<>();

    /** Document providers can be slow (Drive downloads on open): never on the main thread. */
    private ExecutorService executor;

    /**
     * A document another app (Files, Drive, a mail) asked this one to show, with the
     * flags of the permission that came with it; null once the web side has taken it.
     */
    private Uri incoming;
    private int incomingFlags;
    /**
     * The intent the activity was started with is looked at once per process: a
     * recreated activity gets it again, and must not open its document a second time
     * over what the user has done since.
     */
    private static boolean launchIntentSeen;

    /**
     * A print asked for while the app was not in front (the pages took long to prepare
     * and the user went elsewhere): started when the activity comes back. Main thread only.
     */
    private PendingPrint pendingPrint;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());

    @Override
    public void load() {
        executor = Executors.newSingleThreadExecutor();
        // No session survives a restart: whatever is there was left by a process that died.
        File[] leftovers = cacheDir().listFiles();
        if (leftovers != null) {
            for (File file : leftovers) {
                file.delete();
            }
        }
        // What a process that died left. The activity that goes ends its print jobs
        // itself; a file that still has its job is not this sweep's.
        File[] printed = printDir().listFiles();
        if (printed != null) {
            for (File file : printed) {
                if (!PdfPrintAdapter.owns(file)) {
                    file.delete();
                }
            }
        }
        if (!launchIntentSeen) {
            launchIntentSeen = true;
            consider(getActivity().getIntent());
        }
    }

    /** The app was already running when a document was sent to it. */
    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        consider(intent);
    }

    /** Keeps the document of a "view" intent for the web side, and tells it. */
    private void consider(Intent intent) {
        if (intent == null || !Intent.ACTION_VIEW.equals(intent.getAction())) {
            return;
        }
        Uri uri = intent.getData();
        // Brought back from the recents after the process died: the document was shown
        // then, and the work made since comes back from the autosave.
        boolean fromHistory = (intent.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0;
        if (uri == null || fromHistory || !ContentResolver.SCHEME_CONTENT.equals(uri.getScheme())) {
            return;
        }
        synchronized (lock) {
            incoming = uri;
            incomingFlags = intent.getFlags();
        }
        // Retained: at a cold start the page is not listening yet.
        notifyListeners("incoming", new JSObject(), true);
    }

    @Override
    protected void handleOnDestroy() {
        // The web view goes with the activity: nobody will finish this save.
        synchronized (lock) {
            if (session != null && !session.finishing) {
                discard(session);
                session = null;
            }
        }
        // Nor show the print dialog: the page that asked is going.
        PendingPrint pending = pendingPrint;
        pendingPrint = null;
        if (pending != null) {
            pending.file.delete();
            pending.call.reject("The app was closed before printing", "PRINT_FAILED");
        }
        // The system closes the print dialog of an activity that is destroyed, and does
        // not tell its adapter (no onFinish): its file would stay, counted as in use.
        // Only the jobs of this plugin: a newer activity may already be printing.
        PdfPrintAdapter.releaseAll(this);
        executor.shutdown();
    }

    @Override
    protected void handleOnResume() {
        super.handleOnResume();
        final PendingPrint pending = pendingPrint;
        if (pending == null) {
            return;
        }
        pendingPrint = null;
        // After this callback, when the activity is really in front.
        mainHandler.post(() -> startPrint(pending));
    }

    // ---------------------------------------------------------------- open

    @PluginMethod
    public void open(PluginCall call) {
        Double maxBytes = call.getDouble("maxBytes");
        if (maxBytes == null || !(maxBytes > 0)) {
            call.reject("maxBytes is required", "INVALID_ARGUMENT");
            return;
        }
        if (!takeDialog(call)) {
            return;
        }
        if (Boolean.TRUE.equals(call.getBoolean("incoming", false))) {
            openIncoming(call, (long) Math.floor(maxBytes));
            return;
        }
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        // No provider knows the type of an .a4p file: any file can be chosen, and the web
        // side decides whether it is a document of the app.
        intent.setType("*/*");
        intent.addFlags(READ_WRITE | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
        launch(call, intent, "onOpenResult");
    }

    @ActivityCallback
    private void onOpenResult(PluginCall call, ActivityResult result) {
        Uri uri = resultUri(result);
        if (isDangling(call)) {
            // The activity was recreated while the dialog was open: the page that asked
            // is gone, and the one that replaced it asked for nothing.
            releaseDialog();
            if (call != null) {
                call.resolve(cancelled());
            }
            return;
        }
        if (uri == null) {
            releaseDialog();
            call.resolve(cancelled());
            return;
        }
        // A read-only provider only grants reading: "Save" will then ask where to write.
        int granted = result.getData().getFlags() & READ_WRITE;
        // The document the app already works on may be chosen again: a failure to read it
        // now must not take away the permission "Save" relies on.
        final boolean known = isPersisted(uri, false);
        persist(uri, granted == 0 ? Intent.FLAG_GRANT_READ_URI_PERMISSION : granted);

        read(call, uri, known, (long) Math.floor(call.getDouble("maxBytes", 0d)));
    }

    /**
     * The document another app sent, without a dialog; "cancelled" when there is none.
     * The sender decides what comes with it: often reading only, and for as long as the
     * activity lives. "Save" then asks where to write, as after any read-only open.
     */
    private void openIncoming(PluginCall call, long maxBytes) {
        Uri uri;
        int flags;
        synchronized (lock) {
            uri = incoming;
            flags = incomingFlags;
            incoming = null;
        }
        if (uri == null) {
            releaseDialog();
            call.resolve(cancelled());
            return;
        }
        boolean known = isPersisted(uri, false);
        if ((flags & Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION) != 0) {
            int granted = flags & READ_WRITE;
            persist(uri, granted == 0 ? Intent.FLAG_GRANT_READ_URI_PERMISSION : granted);
        }
        read(call, uri, known, maxBytes);
    }

    /** Copies the document into the cache and answers the call; ends the "dialog". */
    private void read(PluginCall call, Uri uri, boolean known, long maxBytes) {
        run(call, () -> {
            try {
                JSObject ret = copyToCache(uri, maxBytes);
                // The web side gives the permission back when it does not open the
                // document after all, unless the app held it before.
                ret.put("known", known);
                call.resolve(ret);
            } catch (CodedException e) {
                // Nothing was opened: the app has no use for a document it did not know.
                if (!known) {
                    forgetUri(uri);
                }
                call.reject(e.getMessage(), e.code, e);
            } finally {
                releaseDialog();
            }
        });
    }

    private JSObject copyToCache(Uri uri, long maxBytes) throws CodedException {
        String[] name = new String[1];
        long declared = queryNameAndSize(uri, name);
        if (declared > maxBytes) {
            throw new CodedException("TOO_LARGE", "The document is larger than " + maxBytes + " bytes", null);
        }
        File copy;
        try {
            copy = new File(ensureCacheDir(), UUID.randomUUID() + ".a4p");
        } catch (IOException e) {
            throw new CodedException("READ_FAILED", String.valueOf(e), e);
        }
        long size = 0;
        boolean done = false;
        try (InputStream in = getContext().getContentResolver().openInputStream(uri); OutputStream out = new FileOutputStream(copy)) {
            if (in == null) {
                throw new IOException("The provider gave no stream");
            }
            byte[] buffer = new byte[COPY_BUFFER];
            int read;
            while ((read = in.read(buffer)) != -1) {
                size += read;
                // The declared size can be missing or wrong: the bytes are what counts.
                if (size > maxBytes) {
                    throw new CodedException("TOO_LARGE", "The document is larger than " + maxBytes + " bytes", null);
                }
                out.write(buffer, 0, read);
            }
            done = true;
        } catch (CodedException e) {
            throw e;
        } catch (Exception e) {
            // IOException, and what a provider throws across the binder (SecurityException...).
            // The copy is written to the device: when it is full, the document is not at fault.
            throw new CodedException(isNoSpace(e) ? "NO_SPACE" : "READ_FAILED", String.valueOf(e), e);
        } finally {
            if (!done) {
                copy.delete();
            }
        }
        JSObject ret = new JSObject();
        ret.put("uri", uri.toString());
        ret.put("name", name[0] != null ? name[0] : "");
        ret.put("path", copy.getAbsolutePath());
        ret.put("size", size);
        return ret;
    }

    /** Deletes the cache copy made by open once the web side has read it. */
    @PluginMethod
    public void release(PluginCall call) {
        String path = call.getString("path");
        if (path == null) {
            call.reject("path is required", "INVALID_ARGUMENT");
            return;
        }
        try {
            File dir = cacheDir().getCanonicalFile();
            File file = new File(path).getCanonicalFile();
            // Only ever delete inside our own directory.
            if (dir.equals(file.getParentFile())) {
                file.delete();
            }
            call.resolve();
        } catch (IOException e) {
            call.reject(String.valueOf(e), "READ_FAILED", e);
        }
    }

    // -------------------------------------------------------------- create

    @PluginMethod
    public void create(PluginCall call) {
        String suggestedName = call.getString("suggestedName");
        if (suggestedName == null || suggestedName.isEmpty()) {
            call.reject("suggestedName is required", "INVALID_ARGUMENT");
            return;
        }
        if (!takeDialog(call)) {
            return;
        }
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        // With a type that has a known extension, the dialog appends that extension to the
        // name (".a4p.zip"). The default one has none; an export names its own
        // ("application/pdf" for a name that ends in ".pdf").
        String mimeType = call.getString("mimeType", DEFAULT_TYPE);
        intent.setType(mimeType == null || mimeType.isEmpty() ? DEFAULT_TYPE : mimeType);
        intent.putExtra(Intent.EXTRA_TITLE, suggestedName);
        intent.addFlags(READ_WRITE);
        if (persists(call)) {
            intent.addFlags(Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
        }
        launch(call, intent, "onCreateResult");
    }

    @ActivityCallback
    private void onCreateResult(PluginCall call, ActivityResult result) {
        Uri uri = resultUri(result);
        if (isDangling(call)) {
            // The activity was recreated while the dialog was open: nobody is left to write
            // into the document the dialog has just created. Do not leave an empty file.
            releaseDialog();
            if (uri != null) {
                run(null, () -> {
                    String[] name = new String[1];
                    if (queryNameAndSize(uri, name) == 0) {
                        deleteDocument(uri);
                    }
                });
            }
            if (call != null) {
                call.resolve(cancelled());
            }
            return;
        }
        if (uri == null) {
            releaseDialog();
            call.resolve(cancelled());
            return;
        }
        // The document the app already works on may be chosen: a save that fails must not
        // take away the permission the next "Save" relies on.
        final boolean known = isPersisted(uri, false);
        // An export is written once, now: the permission the dialog gave lasts as long as
        // the activity (see canWrite), and an app only has so many to persist.
        final boolean persist = persists(call);
        if (persist) {
            persist(uri, READ_WRITE);
        }
        String suggestedName = call.getString("suggestedName", "");
        run(call, () -> {
            try {
                // The provider may have renamed it ("name (1).a4p"): say what it really is.
                String[] name = new String[1];
                long size = queryNameAndSize(uri, name);
                synchronized (lock) {
                    if (size == 0) {
                        createdEmpty.add(uri.toString());
                    } else if (!known && persist) {
                        grantedForSave.add(uri.toString());
                    }
                }
                JSObject ret = new JSObject();
                ret.put("uri", uri.toString());
                ret.put("name", name[0] != null ? name[0] : suggestedName);
                call.resolve(ret);
            } finally {
                releaseDialog();
            }
        });
    }

    /** False for a document that is only written once (an export): nothing is persisted on it. */
    private static boolean persists(PluginCall call) {
        return !Boolean.FALSE.equals(call.getBoolean("persist", true));
    }

    // --------------------------------------------------------------- write

    @PluginMethod
    public void beginWrite(PluginCall call) {
        String uriString = call.getString("uri");
        if (uriString == null) {
            call.reject("uri is required", "INVALID_ARGUMENT");
            return;
        }
        Uri uri = Uri.parse(uriString);
        synchronized (lock) {
            if (session != null) {
                call.reject("Another save is in progress", "BUSY");
                return;
            }
        }
        if (!canWrite(uri)) {
            call.reject("The app may no longer write to this document", "PERMISSION_LOST");
            return;
        }
        // Better known now than after the whole document has crossed the bridge.
        try (Cursor cursor = getContext().getContentResolver().query(uri, new String[] { OpenableColumns.DISPLAY_NAME }, null, null, null)) {
            if (cursor == null || !cursor.moveToFirst()) {
                call.reject("The document no longer exists", "NOT_FOUND");
                return;
            }
        } catch (SecurityException e) {
            call.reject(String.valueOf(e), "PERMISSION_LOST", e);
            return;
        } catch (Exception e) {
            // A provider that cannot answer says nothing about the document: finishWrite will tell.
        }
        WriteSession created;
        try {
            File temp = new File(ensureCacheDir(), "write-" + UUID.randomUUID() + ".tmp");
            created = new WriteSession(uri, temp);
            created.out = new FileOutputStream(temp);
        } catch (IOException e) {
            call.reject(String.valueOf(e), isNoSpace(e) ? "NO_SPACE" : "WRITE_FAILED", e);
            return;
        }
        synchronized (lock) {
            if (session != null) {
                discard(created);
                call.reject("Another save is in progress", "BUSY");
                return;
            }
            session = created;
        }
        JSObject ret = new JSObject();
        ret.put("session", created.id);
        call.resolve(ret);
    }

    /** A session that gathers its chunks in a file of the cache, for printWritten. */
    @PluginMethod
    public void beginCacheWrite(PluginCall call) {
        synchronized (lock) {
            if (session != null) {
                call.reject("Another save is in progress", "BUSY");
                return;
            }
        }
        WriteSession created;
        try {
            File dir = printDir();
            if (!dir.isDirectory() && !dir.mkdirs()) {
                throw new IOException("cannot create " + dir);
            }
            File temp = new File(dir, "print-" + UUID.randomUUID() + ".pdf");
            created = new WriteSession(null, temp);
            created.out = new FileOutputStream(temp);
        } catch (IOException e) {
            call.reject(String.valueOf(e), isNoSpace(e) ? "NO_SPACE" : "WRITE_FAILED", e);
            return;
        }
        synchronized (lock) {
            if (session != null) {
                discard(created);
                call.reject("Another save is in progress", "BUSY");
                return;
            }
            session = created;
        }
        JSObject ret = new JSObject();
        ret.put("session", created.id);
        call.resolve(ret);
    }

    @PluginMethod
    public void writeChunk(PluginCall call) {
        String data = call.getString("data");
        if (data == null) {
            call.reject("data is required", "INVALID_ARGUMENT");
            return;
        }
        synchronized (lock) {
            WriteSession current = sessionOf(call);
            if (current == null) {
                return;
            }
            try {
                current.out.write(Base64.decode(data, Base64.NO_WRAP));
                call.resolve();
            } catch (IOException | IllegalArgumentException e) {
                // A session that missed a chunk cannot give a valid file.
                discard(current);
                session = null;
                if (e instanceof IllegalArgumentException) {
                    call.reject("data is not base64", "INVALID_ARGUMENT", e);
                } else {
                    call.reject(String.valueOf(e), isNoSpace(e) ? "NO_SPACE" : "WRITE_FAILED", e);
                }
            }
        }
    }

    @PluginMethod
    public void finishWrite(PluginCall call) {
        final WriteSession current;
        synchronized (lock) {
            current = sessionOf(call);
            if (current == null) {
                return;
            }
            if (current.uri == null) {
                // Still there for printWritten, or abortWrite.
                call.reject("This session writes to no document", "INVALID_ARGUMENT");
                return;
            }
            current.finishing = true;
        }
        run(call, () -> {
            try {
                current.out.close();
                current.out = null;
                long size = copyToDocument(current.temp, current.uri);
                String[] name = new String[1];
                queryNameAndSize(current.uri, name);
                synchronized (lock) {
                    // It holds the user's work now.
                    createdEmpty.remove(current.uri.toString());
                    grantedForSave.remove(current.uri.toString());
                }
                JSObject ret = new JSObject();
                ret.put("name", name[0] != null ? name[0] : "");
                ret.put("size", size);
                call.resolve(ret);
            } catch (SecurityException e) {
                call.reject(String.valueOf(e), "PERMISSION_LOST", e);
            } catch (FileNotFoundException e) {
                call.reject(String.valueOf(e), "NOT_FOUND", e);
            } catch (Exception e) {
                call.reject(String.valueOf(e), isNoSpace(e) ? "NO_SPACE" : "WRITE_FAILED", e);
            } finally {
                synchronized (lock) {
                    discard(current);
                    if (session == current) {
                        session = null;
                    }
                }
            }
        });
    }

    /** Replaces the content of the document with the temp file. Not atomic: the framework has no such thing. */
    private long copyToDocument(File temp, Uri uri) throws IOException {
        ContentResolver resolver = getContext().getContentResolver();
        long size = 0;
        // The temp file is opened first: opening the document empties it, which must not
        // happen when there is nothing to put in its place.
        InputStream source;
        try {
            source = new FileInputStream(temp);
        } catch (FileNotFoundException e) {
            // Not the document that is missing: the caller must not take it for that.
            throw new IOException("The data to write is gone", e);
        }
        try (InputStream in = source) {
            OutputStream target;
            try {
                // "wt" truncates: a document that gets shorter must not keep the end of the old one.
                target = resolver.openOutputStream(uri, "wt");
            } catch (IllegalArgumentException | UnsupportedOperationException e) {
                // A provider that does not know this mode; "rwt" truncates as well.
                target = resolver.openOutputStream(uri, "rwt");
            }
            if (target == null) {
                throw new IOException("The provider gave no stream");
            }
            try (OutputStream out = target) {
                byte[] buffer = new byte[COPY_BUFFER];
                int read;
                while ((read = in.read(buffer)) != -1) {
                    out.write(buffer, 0, read);
                    size += read;
                }
                out.flush();
            }
        }
        return size;
    }

    /**
     * Gives up a save: the temp file of the session goes, and, with deleteDocument, the
     * document itself when it is one the "save" dialog created for this save. Never fails.
     */
    @PluginMethod
    public void abortWrite(PluginCall call) {
        String id = call.getString("session");
        String uriString = call.getString("uri");
        boolean deleteDocument = Boolean.TRUE.equals(call.getBoolean("deleteDocument", false));
        boolean delete = false;
        boolean giveBack = false;
        synchronized (lock) {
            // While the copy runs, the session belongs to finishWrite, which cleans up itself.
            if (session != null && session.id.equals(id) && !session.finishing) {
                discard(session);
                session = null;
            }
            if (deleteDocument && uriString != null) {
                delete = createdEmpty.remove(uriString);
                giveBack = grantedForSave.remove(uriString);
            }
        }
        if (delete) {
            Uri uri = Uri.parse(uriString);
            run(null, () -> {
                deleteDocument(uri);
                forgetUri(uri);
            });
        } else if (giveBack) {
            // The document stays, with whatever the save left in it; the app keeps no hold on it.
            forgetUri(Uri.parse(uriString));
        }
        call.resolve();
    }

    /** Gives back the persisted permission on a document the app no longer writes to. Never fails. */
    @PluginMethod
    public void forget(PluginCall call) {
        String uriString = call.getString("uri");
        if (uriString != null) {
            forgetUri(Uri.parse(uriString));
            synchronized (lock) {
                createdEmpty.remove(uriString);
                grantedForSave.remove(uriString);
            }
        }
        call.resolve();
    }

    // --------------------------------------------------------------- print

    /**
     * Hands the file of a cache session to the system print dialog, and answers once the
     * dialog has been started. The session is consumed whatever happens; the file is the
     * print job's from then on (PdfPrintAdapter deletes it).
     */
    @PluginMethod
    public void printWritten(PluginCall call) {
        final File file;
        synchronized (lock) {
            WriteSession current = sessionOf(call);
            if (current == null) {
                return;
            }
            session = null;
            if (current.uri != null) {
                discard(current);
                call.reject("This session writes to a document", "INVALID_ARGUMENT");
                return;
            }
            try {
                current.out.close();
                current.out = null;
            } catch (IOException e) {
                discard(current);
                call.reject(String.valueOf(e), isNoSpace(e) ? "NO_SPACE" : "WRITE_FAILED", e);
                return;
            }
            file = current.temp;
        }
        if (!getContext().getPackageManager().hasSystemFeature(PackageManager.FEATURE_PRINTING)) {
            file.delete();
            call.reject("This device cannot print", "NO_PRINT_SERVICE");
            return;
        }
        String jobName = call.getString("jobName", "");
        Integer pageCount = call.getInt("pageCount", 0);
        final PendingPrint print = new PendingPrint(
            call,
            file,
            jobName == null || jobName.trim().isEmpty() ? "A4 Photos" : jobName,
            pageCount == null ? 0 : pageCount,
            Boolean.TRUE.equals(call.getBoolean("landscape", false))
        );
        // The dialog belongs to the activity, and is asked for on its thread.
        mainHandler.post(() -> startPrint(print));
    }

    /** Main thread. Shows the print dialog, or keeps the print for when the app is back in front. */
    private void startPrint(PendingPrint print) {
        androidx.appcompat.app.AppCompatActivity activity = getActivity();
        if (activity == null || activity.isFinishing() || activity.isDestroyed()) {
            print.file.delete();
            print.call.reject("The app was closed before printing", "PRINT_FAILED");
            return;
        }
        if (!activity.getLifecycle().getCurrentState().isAtLeast(Lifecycle.State.RESUMED)) {
            // The system refuses a dialog asked for from the background.
            PendingPrint replaced = pendingPrint;
            pendingPrint = print;
            if (replaced != null) {
                replaced.file.delete();
                replaced.call.reject("Another print took its place", "PRINT_FAILED");
            }
            return;
        }
        PdfPrintAdapter adapter = null;
        try {
            // From the activity: the print manager of any other context refuses to print.
            PrintManager manager = (PrintManager) activity.getSystemService(Context.PRINT_SERVICE);
            if (manager == null) {
                print.file.delete();
                print.call.reject("This device has no print service", "NO_PRINT_SERVICE");
                return;
            }
            // One paper for the whole job, which every page of the file was written
            // for: portrait sheets, or landscape ones when all the pages are landscape.
            // A page of another shape would be shrunk to fit.
            PrintAttributes.MediaSize a4 = PrintAttributes.MediaSize.ISO_A4;
            PrintAttributes attributes = new PrintAttributes.Builder()
                .setMediaSize(print.landscape ? a4.asLandscape() : a4)
                .setColorMode(PrintAttributes.COLOR_MODE_COLOR)
                .setMinMargins(PrintAttributes.Margins.NO_MARGINS)
                .build();
            adapter = new PdfPrintAdapter(this, print.file, print.jobName, print.pageCount);
            PrintJob job = manager.print(print.jobName, adapter, attributes);
            if (job == null) {
                // No dialog, and no exception: printing is turned off by the policy of
                // the device (the system says so itself), or the dialog could not be
                // started. The adapter may never be told the end.
                adapter.release();
                print.call.reject("The print dialog could not be shown", "PRINT_FAILED");
                return;
            }
            print.call.resolve();
        } catch (Exception e) {
            if (adapter != null) {
                adapter.release();
            }
            print.file.delete();
            print.call.reject(String.valueOf(e), "PRINT_FAILED", e);
        }
    }

    // ------------------------------------------------------------- helpers

    /** The session the call names, or null after rejecting the call. Call with the lock held. */
    private WriteSession sessionOf(PluginCall call) {
        String id = call.getString("session");
        if (session == null || !session.id.equals(id) || session.finishing) {
            call.reject("No such save in progress", "UNKNOWN_SESSION");
            return null;
        }
        return session;
    }

    /** Closes and deletes what a session holds in the cache. */
    private static void discard(WriteSession session) {
        if (session.out != null) {
            try {
                session.out.close();
            } catch (IOException e) {
                // The file is deleted anyway.
            }
            session.out = null;
        }
        session.temp.delete();
    }

    /** One system dialog at a time. */
    private boolean takeDialog(PluginCall call) {
        synchronized (lock) {
            if (dialogOpen) {
                call.reject("Another file dialog is open", "BUSY");
                return false;
            }
            dialogOpen = true;
            return true;
        }
    }

    private void releaseDialog() {
        synchronized (lock) {
            dialogOpen = false;
        }
    }

    private void launch(PluginCall call, Intent intent, String callbackName) {
        try {
            // Capacitor keeps the call with the activity state, and hands it (or what is
            // left of it) to the callback even when the activity was recreated meanwhile.
            startActivityForResult(call, intent, callbackName);
        } catch (Exception e) {
            // No app on the device answers this intent.
            releaseDialog();
            call.reject(String.valueOf(e), "open".equals(call.getMethodName()) ? "READ_FAILED" : "WRITE_FAILED", e);
        }
    }

    /** Runs on the executor; when it cannot (the activity is going away), the call is rejected. */
    private void run(PluginCall call, Runnable task) {
        try {
            executor.execute(task);
        } catch (RejectedExecutionException e) {
            releaseDialog();
            if (call != null) {
                call.reject(String.valueOf(e), "open".equals(call.getMethodName()) ? "READ_FAILED" : "WRITE_FAILED", e);
            }
        }
    }

    /**
     * True for the call Capacitor rebuilds from the saved activity state: it has the
     * arguments of the original one, but no page is waiting for its answer.
     */
    private static boolean isDangling(PluginCall call) {
        return call == null || PluginCall.CALLBACK_ID_DANGLING.equals(call.getCallbackId());
    }

    private static Uri resultUri(ActivityResult result) {
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null) {
            return null;
        }
        return result.getData().getData();
    }

    private static JSObject cancelled() {
        JSObject ret = new JSObject();
        ret.put("cancelled", true);
        return ret;
    }

    private void persist(Uri uri, int flags) {
        try {
            getContext().getContentResolver().takePersistableUriPermission(uri, flags);
        } catch (Exception e) {
            // Not every provider lets a permission be kept: it then lasts as long as the
            // activity, and a later "Save" asks where to write.
        }
    }

    private void forgetUri(Uri uri) {
        ContentResolver resolver = getContext().getContentResolver();
        // Released one by one: asking for a flag that was not persisted throws.
        for (int flag : new int[] { Intent.FLAG_GRANT_WRITE_URI_PERMISSION, Intent.FLAG_GRANT_READ_URI_PERMISSION }) {
            try {
                resolver.releasePersistableUriPermission(uri, flag);
            } catch (Exception e) {
                // Not persisted, or already gone.
            }
        }
    }

    private void deleteDocument(Uri uri) {
        try {
            DocumentsContract.deleteDocument(getContext().getContentResolver(), uri);
        } catch (Exception e) {
            // Best effort: some providers do not delete; an empty file stays behind.
        }
    }

    /**
     * Whether the app may write to the document: with a persisted permission, or with the
     * one the dialog gave for as long as the activity lives (providers that persist nothing).
     */
    private boolean canWrite(Uri uri) {
        if (isPersisted(uri, true)) {
            return true;
        }
        Context context = getContext();
        return (
            context.checkUriPermission(uri, Process.myPid(), Process.myUid(), Intent.FLAG_GRANT_WRITE_URI_PERMISSION) ==
            PackageManager.PERMISSION_GRANTED
        );
    }

    private boolean isPersisted(Uri uri, boolean forWriting) {
        for (UriPermission permission : getContext().getContentResolver().getPersistedUriPermissions()) {
            if (permission.getUri().equals(uri) && (!forWriting || permission.isWritePermission())) {
                return true;
            }
        }
        return false;
    }

    /** The size the provider declares, -1 when it does not say; the display name in name[0], null when unknown. */
    private long queryNameAndSize(Uri uri, String[] name) {
        long size = -1;
        String[] columns = { OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE };
        try (Cursor cursor = getContext().getContentResolver().query(uri, columns, null, null, null)) {
            if (cursor != null && cursor.moveToFirst()) {
                int nameColumn = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                if (nameColumn >= 0 && !cursor.isNull(nameColumn)) {
                    name[0] = cursor.getString(nameColumn);
                }
                int sizeColumn = cursor.getColumnIndex(OpenableColumns.SIZE);
                if (sizeColumn >= 0 && !cursor.isNull(sizeColumn)) {
                    size = cursor.getLong(sizeColumn);
                }
            }
        } catch (Exception e) {
            // A provider that cannot answer: the name and the size stay unknown.
        }
        return size;
    }

    private File cacheDir() {
        return new File(getContext().getCacheDir(), CACHE_DIR);
    }

    private File printDir() {
        return new File(getContext().getCacheDir(), PRINT_DIR);
    }

    private File ensureCacheDir() throws IOException {
        File dir = cacheDir();
        if (!dir.isDirectory() && !dir.mkdirs()) {
            throw new IOException("cannot create " + dir);
        }
        return dir;
    }

    /** "No space left on device", which reaches Java as an IOException caused by an ErrnoException. */
    private static boolean isNoSpace(Throwable error) {
        for (Throwable e = error; e != null; e = e.getCause()) {
            if (e instanceof ErrnoException && ((ErrnoException) e).errno == OsConstants.ENOSPC) {
                return true;
            }
            String message = e.getMessage();
            if (message != null && (message.contains("ENOSPC") || message.contains("No space left"))) {
                return true;
            }
            if (e.getCause() == e) {
                break;
            }
        }
        return false;
    }
}
