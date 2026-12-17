package com.tourdeww.wwayfinder;

import android.content.ClipData;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.media.MediaScannerConnection;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

@CapacitorPlugin(name = "RouteExport")
public class RouteExportPlugin extends Plugin {

    private static String sanitizeFilename(String raw) {
        if (raw == null || raw.trim().isEmpty()) {
            return "WWayfinder-Route.gpx";
        }
        String cleaned = raw.trim().replaceAll("[\\\\/:*?\"<>|]+", "-").replaceAll("\\.\\.+", ".");
        while (cleaned.startsWith(".") || cleaned.startsWith("-")) {
            cleaned = cleaned.substring(1);
        }
        return cleaned.isEmpty() ? "WWayfinder-Route.gpx" : cleaned;
    }

    private File writeCacheRouteFile(String filename, String content) throws IOException {
        File sharedDir = new File(getContext().getCacheDir(), "shared_routes");
        if (!sharedDir.exists() && !sharedDir.mkdirs()) {
            throw new IOException("Could not create shared_routes cache directory");
        }
        File outFile = new File(sharedDir, filename);
        try (FileOutputStream fos = new FileOutputStream(outFile, false)) {
            fos.write(content.getBytes(StandardCharsets.UTF_8));
            fos.flush();
        }
        return outFile;
    }

    @PluginMethod
    public void saveToDownloads(PluginCall call) {
        String rawFilename = call.getString("filename");
        String content = call.getString("content");
        String mimeType = call.getString("mimeType", "application/gpx+xml");

        if (content == null) {
            call.reject("Missing file content");
            return;
        }

        String safeName = sanitizeFilename(rawFilename);
        String safeMime = (mimeType != null && !mimeType.trim().isEmpty()) ? mimeType.trim() : "application/gpx+xml";
        byte[] bytes = content.getBytes(StandardCharsets.UTF_8);

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            ContentResolver resolver = getContext().getContentResolver();
            ContentValues values = new ContentValues();
            values.put(MediaStore.MediaColumns.DISPLAY_NAME, safeName);
            values.put(MediaStore.MediaColumns.MIME_TYPE, safeMime);
            values.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
            values.put(MediaStore.MediaColumns.IS_PENDING, 1);

            Uri itemUri = null;
            try {
                itemUri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                if (itemUri == null) {
                    throw new IOException("MediaStore returned null URI");
                }
                try (OutputStream out = resolver.openOutputStream(itemUri, "w")) {
                    if (out == null) {
                        throw new IOException("Could not open Downloads output stream");
                    }
                    out.write(bytes);
                    out.flush();
                }
                ContentValues done = new ContentValues();
                done.put(MediaStore.MediaColumns.IS_PENDING, 0);
                resolver.update(itemUri, done, null, null);

                JSObject ret = new JSObject();
                ret.put("uri", itemUri.toString());
                ret.put("filename", safeName);
                ret.put("folder", "Downloads");
                call.resolve(ret);
                return;
            } catch (Exception ex) {
                if (itemUri != null) {
                    try {
                        resolver.delete(itemUri, null, null);
                    } catch (Exception ignored) {
                        // Ignore cleanup error
                    }
                }
                call.reject("Failed to save to Downloads: " + ex.getLocalizedMessage(), ex);
                return;
            }
        }

        try {
            File dir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS);
            if (dir == null || (!dir.exists() && !dir.mkdirs())) {
                dir = getContext().getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
            }
            if (dir == null) {
                call.reject("Downloads directory unavailable");
                return;
            }
            File outFile = new File(dir, safeName);
            try (FileOutputStream fos = new FileOutputStream(outFile, false)) {
                fos.write(bytes);
                fos.flush();
            }
            MediaScannerConnection.scanFile(
                getContext(),
                new String[] { outFile.getAbsolutePath() },
                new String[] { safeMime },
                null
            );

            JSObject ret = new JSObject();
            ret.put("uri", Uri.fromFile(outFile).toString());
            ret.put("filename", safeName);
            ret.put("folder", "Downloads");
            call.resolve(ret);
        } catch (Exception ex) {
            call.reject("Failed to save file: " + ex.getLocalizedMessage(), ex);
        }
    }

    @PluginMethod
    public void shareFile(PluginCall call) {
        String rawFilename = call.getString("filename");
        String content = call.getString("content");
        String mimeType = call.getString("mimeType", "application/gpx+xml");
        String dialogTitle = call.getString("dialogTitle", "Share Route File");

        if (content == null) {
            call.reject("Missing file content");
            return;
        }

        try {
            String safeName = sanitizeFilename(rawFilename);
            String safeMime = (mimeType != null && !mimeType.trim().isEmpty()) ? mimeType.trim() : "application/gpx+xml";
            File outFile = writeCacheRouteFile(safeName, content);

            Uri contentUri = FileProvider.getUriForFile(
                getContext(),
                getContext().getPackageName() + ".fileprovider",
                outFile
            );

            // Strictly file-only ACTION_SEND (no EXTRA_TEXT) so WhatsApp and cycling apps attach the actual .gpx/.tcx file
            Intent sendIntent = new Intent(Intent.ACTION_SEND);
            sendIntent.setType(safeMime);
            sendIntent.putExtra(Intent.EXTRA_STREAM, contentUri);
            sendIntent.putExtra(Intent.EXTRA_SUBJECT, safeName);
            sendIntent.setClipData(ClipData.newRawUri(safeName, contentUri));
            sendIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);

            Intent chooser = Intent.createChooser(sendIntent, dialogTitle);
            chooser.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            getActivity().startActivity(chooser);

            JSObject ret = new JSObject();
            ret.put("uri", contentUri.toString());
            ret.put("filename", safeName);
            call.resolve(ret);
        } catch (Exception ex) {
            call.reject("Could not share route file: " + ex.getLocalizedMessage(), ex);
        }
    }

    @PluginMethod
    public void openFile(PluginCall call) {
        String rawFilename = call.getString("filename");
        String content = call.getString("content");
        String mimeType = call.getString("mimeType", "application/gpx+xml");
        String dialogTitle = call.getString("dialogTitle", "Open Route With");

        if (content == null) {
            call.reject("Missing file content");
            return;
        }

        try {
            String safeName = sanitizeFilename(rawFilename);
            String safeMime = (mimeType != null && !mimeType.trim().isEmpty()) ? mimeType.trim() : "application/gpx+xml";
            File outFile = writeCacheRouteFile(safeName, content);

            Uri contentUri = FileProvider.getUriForFile(
                getContext(),
                getContext().getPackageName() + ".fileprovider",
                outFile
            );

            Intent viewIntent = new Intent(Intent.ACTION_VIEW);
            viewIntent.setDataAndType(contentUri, safeMime);
            viewIntent.setClipData(ClipData.newRawUri(safeName, contentUri));
            viewIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);

            if (viewIntent.resolveActivity(getContext().getPackageManager()) == null) {
                viewIntent.setDataAndType(contentUri, "*/*");
            }

            Intent chooser = Intent.createChooser(viewIntent, dialogTitle);
            chooser.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            getActivity().startActivity(chooser);

            JSObject ret = new JSObject();
            ret.put("uri", contentUri.toString());
            ret.put("filename", safeName);
            call.resolve(ret);
        } catch (Exception ex) {
            call.reject("No app found to open route file: " + ex.getLocalizedMessage(), ex);
        }
    }
}
