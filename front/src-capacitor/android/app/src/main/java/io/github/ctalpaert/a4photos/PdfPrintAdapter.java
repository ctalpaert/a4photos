package io.github.ctalpaert.a4photos;

import android.os.Bundle;
import android.os.CancellationSignal;
import android.os.ParcelFileDescriptor;
import android.print.PageRange;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintDocumentInfo;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.RejectedExecutionException;

/**
 * Serves a finished PDF of the app cache to the system print dialog. The pages are
 * what they are (full A4 images, all written for the paper the dialog opens with):
 * whatever paper or margins the user picks, the document does not change, and the
 * print service scales it.
 *
 * The file is this adapter's from its creation, and is deleted when the print job ends
 * (onFinish). The dialog does not outlive the activity that started it: the system
 * closes it when the activity is destroyed, and then never calls onFinish. The plugin
 * of that activity ends the adapters it started that are left at that moment
 * (releaseAll). Only its own: the destruction of a finished activity can be delivered
 * after the next one has opened a print dialog of its own.
 */
final class PdfPrintAdapter extends PrintDocumentAdapter {

    private static final int COPY_BUFFER = 256 * 1024;

    /** The print jobs that have not ended. */
    private static final Set<PdfPrintAdapter> LIVE = Collections.synchronizedSet(new HashSet<>());

    /** Who started the job, and alone ends it early: the plugin of one activity. */
    private final Object owner;
    private final File file;
    private final String jobName;
    private final int pageCount;
    /** The copy can be hundreds of megabytes, and onWrite is called on the main thread. */
    private final ExecutorService executor = Executors.newSingleThreadExecutor();

    PdfPrintAdapter(Object owner, File file, String jobName, int pageCount) {
        this.owner = owner;
        this.file = file;
        this.jobName = jobName;
        this.pageCount = pageCount;
        LIVE.add(this);
    }

    /** Whether a print job that has not ended reads this file. */
    static boolean owns(File file) {
        String path = file.getAbsolutePath();
        synchronized (LIVE) {
            for (PdfPrintAdapter adapter : LIVE) {
                if (adapter.file.getAbsolutePath().equals(path)) {
                    return true;
                }
            }
        }
        return false;
    }

    /**
     * Ends every print job of this owner that has not ended, with its file: for the
     * activity that is destroyed under an open print dialog, whose adapter the system
     * then drops without a word. The jobs of another owner (a newer activity) go on.
     */
    static void releaseAll(Object owner) {
        List<PdfPrintAdapter> left = new ArrayList<>();
        synchronized (LIVE) {
            for (PdfPrintAdapter adapter : LIVE) {
                if (adapter.owner == owner) {
                    left.add(adapter);
                }
            }
        }
        for (PdfPrintAdapter adapter : left) {
            adapter.release();
        }
    }

    /**
     * The end of the job, or a print that could not be started: no more copy, no more
     * file. Harmless when called again.
     */
    void release() {
        // A copy still running loses its file under it and ends; nobody waits for it.
        executor.shutdownNow();
        file.delete();
        LIVE.remove(this);
    }

    @Override
    public void onLayout(
        PrintAttributes oldAttributes,
        PrintAttributes newAttributes,
        CancellationSignal cancellationSignal,
        LayoutResultCallback callback,
        Bundle extras
    ) {
        if (cancellationSignal.isCanceled()) {
            callback.onLayoutCancelled();
            return;
        }
        PrintDocumentInfo info = new PrintDocumentInfo.Builder(jobName + ".pdf")
            .setContentType(PrintDocumentInfo.CONTENT_TYPE_DOCUMENT)
            .setPageCount(pageCount > 0 ? pageCount : PrintDocumentInfo.PAGE_COUNT_UNKNOWN)
            .build();
        // The content never changes, but the dialog must be told when it asks again
        // for other attributes, or it keeps a preview made for the previous ones.
        callback.onLayoutFinished(info, !newAttributes.equals(oldAttributes));
    }

    @Override
    public void onWrite(PageRange[] pages, ParcelFileDescriptor destination, CancellationSignal cancellationSignal, WriteResultCallback callback) {
        try {
            executor.execute(() -> copy(destination, cancellationSignal, callback));
        } catch (RejectedExecutionException e) {
            // The job has ended meanwhile.
            callback.onWriteCancelled();
        }
    }

    /** The whole file, whatever pages are asked for: the system takes the ones it wants. */
    private void copy(ParcelFileDescriptor destination, CancellationSignal cancellationSignal, WriteResultCallback callback) {
        try (InputStream in = new FileInputStream(file); OutputStream out = new FileOutputStream(destination.getFileDescriptor())) {
            byte[] buffer = new byte[COPY_BUFFER];
            int read;
            while ((read = in.read(buffer)) != -1) {
                if (cancellationSignal.isCanceled()) {
                    callback.onWriteCancelled();
                    return;
                }
                out.write(buffer, 0, read);
            }
            out.flush();
            callback.onWriteFinished(new PageRange[] { PageRange.ALL_PAGES });
        } catch (IOException e) {
            if (cancellationSignal.isCanceled()) {
                callback.onWriteCancelled();
            } else {
                callback.onWriteFailed(e.getMessage());
            }
        } catch (RuntimeException e) {
            callback.onWriteFailed(String.valueOf(e));
        }
    }

    @Override
    public void onFinish() {
        release();
    }
}
