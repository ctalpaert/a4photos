package io.github.ctalpaert.a4photos;

import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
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
 * Re-encodes an image as a JPEG with the platform decoder, which also applies the EXIF
 * orientation: images the WebView cannot decode (HEIC from iPhones, mainly), and photos
 * with more pixels than the WebView can be asked to decode, which are reduced on the way
 * (maxLongSide). JPEG has no transparency: the clear parts of an image come out white.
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
        // An image whose long side is above this one is scaled down to it instead: halving
        // alone leaves most photos between 20 and 50 megapixels as large as they were.
        int maxLongSide = call.getInt("maxLongSide", 0);
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.P) {
            call.reject("This Android version cannot decode this image format", "UNSUPPORTED");
            return;
        }
        Bitmap bitmap = null;
        try {
            bitmap = decode(Uri.parse(uri), Math.max(1, minLongSide), maxLongSide);
            if (bitmap.hasAlpha()) {
                // Compressed as it is, its clear parts would come out black: the app shows
                // them white, as the page is and as its thumbnails are made.
                Bitmap flat = Bitmap.createBitmap(bitmap.getWidth(), bitmap.getHeight(), Bitmap.Config.ARGB_8888);
                Canvas canvas = new Canvas(flat);
                canvas.drawColor(Color.WHITE);
                canvas.drawBitmap(bitmap, 0, 0, null);
                bitmap.recycle();
                bitmap = flat;
            }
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
    private Bitmap decode(Uri uri, int minLongSide, int maxLongSide) throws IOException {
        ImageDecoder.Source source = ImageDecoder.createSource(getContext().getContentResolver(), uri);
        return ImageDecoder.decodeBitmap(source, (decoder, info, src) -> {
            // A software bitmap can be compressed; a hardware one cannot be read back.
            decoder.setAllocator(ImageDecoder.ALLOCATOR_SOFTWARE);
            int width = info.getSize().getWidth();
            int height = info.getSize().getHeight();
            int longSide = Math.max(width, height);
            if (maxLongSide > 0 && longSide > maxLongSide) {
                float scale = (float) maxLongSide / longSide;
                decoder.setTargetSize(Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale)));
            } else {
                decoder.setTargetSampleSize(Math.max(1, longSide / minLongSide));
            }
        });
    }
}
