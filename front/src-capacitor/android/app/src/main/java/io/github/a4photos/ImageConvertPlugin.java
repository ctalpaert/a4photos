package io.github.a4photos;

import android.graphics.Bitmap;
import android.graphics.ImageDecoder;
import android.net.Uri;
import android.os.Build;
import androidx.annotation.RequiresApi;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.util.UUID;

/**
 * Converts images the WebView cannot decode (HEIC from iPhones, mainly) to JPEG
 * with the platform decoder, which also applies the EXIF orientation.
 */
@CapacitorPlugin(name = "ImageConvert")
public class ImageConvertPlugin extends Plugin {

    private static final String OUTPUT_DIR = "converted-images";
    private static final int JPEG_QUALITY = 92;

    @PluginMethod
    public void toJpeg(PluginCall call) {
        String uri = call.getString("uri");
        if (uri == null) {
            call.reject("uri is required", "INVALID_ARGUMENT");
            return;
        }
        // Decoding is downsampled so that the long side stays at or above this size.
        int minLongSide = call.getInt("minLongSide", 3508);
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.P) {
            call.reject("This Android version cannot decode this image format", "UNSUPPORTED");
            return;
        }
        Bitmap bitmap = null;
        try {
            bitmap = decode(Uri.parse(uri), Math.max(1, minLongSide));
            File dir = new File(getContext().getCacheDir(), OUTPUT_DIR);
            if (!dir.isDirectory() && !dir.mkdirs()) {
                throw new IOException("cannot create " + dir);
            }
            File out = new File(dir, UUID.randomUUID() + ".jpg");
            try (OutputStream stream = new FileOutputStream(out)) {
                if (!bitmap.compress(Bitmap.CompressFormat.JPEG, JPEG_QUALITY, stream)) {
                    throw new IOException("JPEG encoding failed");
                }
            }
            JSObject ret = new JSObject();
            ret.put("path", out.getAbsolutePath());
            ret.put("width", bitmap.getWidth());
            ret.put("height", bitmap.getHeight());
            call.resolve(ret);
        } catch (OutOfMemoryError e) {
            call.reject("Image too large to convert", "OUT_OF_MEMORY");
        } catch (Exception e) {
            call.reject(String.valueOf(e), "CONVERT_FAILED", e);
        } finally {
            if (bitmap != null) {
                bitmap.recycle();
            }
        }
    }

    /** Deletes a file produced by toJpeg once the web side has read it. */
    @PluginMethod
    public void release(PluginCall call) {
        String path = call.getString("path");
        if (path == null) {
            call.reject("path is required", "INVALID_ARGUMENT");
            return;
        }
        try {
            File dir = new File(getContext().getCacheDir(), OUTPUT_DIR).getCanonicalFile();
            File file = new File(path).getCanonicalFile();
            // Only ever delete inside our own output directory.
            if (dir.equals(file.getParentFile())) {
                file.delete();
            }
            call.resolve();
        } catch (IOException e) {
            call.reject(String.valueOf(e), "RELEASE_FAILED", e);
        }
    }

    @RequiresApi(Build.VERSION_CODES.P)
    private Bitmap decode(Uri uri, int minLongSide) throws IOException {
        ImageDecoder.Source source = ImageDecoder.createSource(getContext().getContentResolver(), uri);
        return ImageDecoder.decodeBitmap(source, (decoder, info, src) -> {
            // A software bitmap can be compressed; a hardware one cannot be read back.
            decoder.setAllocator(ImageDecoder.ALLOCATOR_SOFTWARE);
            int longSide = Math.max(info.getSize().getWidth(), info.getSize().getHeight());
            decoder.setTargetSampleSize(Math.max(1, longSide / minLongSide));
        });
    }
}
