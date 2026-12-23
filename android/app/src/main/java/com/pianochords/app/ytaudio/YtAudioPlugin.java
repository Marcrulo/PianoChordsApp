package com.pianochords.app.ytaudio;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.schabi.newpipe.extractor.InfoItem;
import org.schabi.newpipe.extractor.MediaFormat;
import org.schabi.newpipe.extractor.NewPipe;
import org.schabi.newpipe.extractor.ServiceList;
import org.schabi.newpipe.extractor.search.SearchExtractor;
import org.schabi.newpipe.extractor.services.youtube.linkHandler.YoutubeSearchQueryHandlerFactory;
import org.schabi.newpipe.extractor.stream.AudioStream;
import org.schabi.newpipe.extractor.stream.DeliveryMethod;
import org.schabi.newpipe.extractor.stream.StreamInfo;
import org.schabi.newpipe.extractor.stream.StreamInfoItem;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * EXPERIMENTAL / internal prototype only: finds a song on YouTube and downloads its audio
 * so the web layer can run on-device chord detection. Uses NewPipeExtractor (GPL-3.0).
 */
@CapacitorPlugin(name = "YtAudio")
public class YtAudioPlugin extends Plugin {
    private static final int MAX_RESULTS = 12;
    private static final long CHUNK = 1024 * 1024;
    private static boolean initialized = false;

    private final ExecutorService executor = Executors.newSingleThreadExecutor();

    private static synchronized void ensureInit() {
        if (!initialized) {
            NewPipe.init(new UrlConnectionDownloader());
            initialized = true;
        }
    }

    @PluginMethod
    public void search(final PluginCall call) {
        final String query = call.getString("query");
        if (query == null || query.trim().isEmpty()) {
            call.reject("query is required");
            return;
        }
        executor.execute(() -> {
            ensureInit();
            final JSArray results = new JSArray();
            final Set<String> seen = new HashSet<>();
            Exception lastError = null;
            // YouTube Music "songs" are usually the album version (matches synced-lyrics timing).
            for (final String filter : new String[] {
                    YoutubeSearchQueryHandlerFactory.MUSIC_SONGS, YoutubeSearchQueryHandlerFactory.VIDEOS}) {
                try {
                    final SearchExtractor se = ServiceList.YouTube.getSearchExtractor(
                            query, Collections.singletonList(filter), "");
                    se.fetchPage();
                    for (final InfoItem item : se.getInitialPage().getItems()) {
                        if (!(item instanceof StreamInfoItem) || results.length() >= MAX_RESULTS) continue;
                        final StreamInfoItem s = (StreamInfoItem) item;
                        if (!seen.add(s.getUrl())) continue;
                        final JSObject o = new JSObject();
                        o.put("url", s.getUrl());
                        o.put("title", s.getName());
                        o.put("uploader", s.getUploaderName());
                        o.put("durationSec", s.getDuration());
                        o.put("source", filter);
                        results.put(o);
                    }
                } catch (Exception e) {
                    lastError = e;
                }
            }
            if (results.length() == 0 && lastError != null) {
                call.reject("YouTube search failed: " + lastError.getMessage(), lastError);
                return;
            }
            final JSObject ret = new JSObject();
            ret.put("results", results);
            call.resolve(ret);
        });
    }

    @PluginMethod
    public void downloadAudio(final PluginCall call) {
        final String url = call.getString("url");
        if (url == null) {
            call.reject("url is required");
            return;
        }
        executor.execute(() -> {
            try {
                ensureInit();
                final StreamInfo info = StreamInfo.getInfo(ServiceList.YouTube, url);
                final AudioStream stream = pickStream(info.getAudioStreams());
                if (stream == null) {
                    call.reject("No downloadable audio stream found");
                    return;
                }
                final File dir = new File(getContext().getCacheDir(), "yt-audio");
                if (!dir.exists() && !dir.mkdirs()) throw new IOException("Cannot create cache dir");
                // Keep the cache small: only the latest download is needed.
                final File[] old = dir.listFiles();
                if (old != null) for (final File f : old) //noinspection ResultOfMethodCallIgnored
                    f.delete();
                final MediaFormat fmt = stream.getFormat();
                final String suffix = fmt != null ? fmt.getSuffix() : "m4a";
                final File out = new File(dir, info.getId() + "." + suffix);
                final long bytes = downloadChunked(stream.getContent(), out);

                final JSObject ret = new JSObject();
                ret.put("path", out.getAbsolutePath());
                ret.put("mimeType", fmt != null ? fmt.getMimeType() : "audio/mp4");
                ret.put("bytes", bytes);
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("Audio download failed: " + e.getMessage(), e);
            }
        });
    }

    /** Smallest progressive stream, preferring M4A/AAC (most reliably decodable by the WebView). */
    private static AudioStream pickStream(final List<AudioStream> streams) {
        final List<AudioStream> ok = new ArrayList<>();
        for (final AudioStream s : streams) {
            if (s.getDeliveryMethod() == DeliveryMethod.PROGRESSIVE_HTTP && s.isUrl()) ok.add(s);
        }
        AudioStream best = null;
        for (final AudioStream s : ok) {
            if (best == null) {
                best = s;
                continue;
            }
            final boolean sM4a = s.getFormat() == MediaFormat.M4A;
            final boolean bM4a = best.getFormat() == MediaFormat.M4A;
            if (sM4a != bM4a) {
                if (sM4a) best = s;
            } else if (s.getAverageBitrate() > 0 && s.getAverageBitrate() < best.getAverageBitrate()) {
                best = s;
            }
        }
        return best;
    }

    /** Download using the "range" query parameter in 1 MB chunks (avoids throttled single requests). */
    private static long downloadChunked(final String url, final File out) throws IOException {
        long pos = 0;
        try (OutputStream os = new FileOutputStream(out)) {
            while (true) {
                final String sep = url.contains("?") ? "&" : "?";
                final URL u = new URL(url + sep + "range=" + pos + "-" + (pos + CHUNK - 1));
                final HttpURLConnection c = (HttpURLConnection) u.openConnection();
                c.setConnectTimeout(15_000);
                c.setReadTimeout(30_000);
                c.setRequestProperty("User-Agent", UrlConnectionDownloader.USER_AGENT);
                try {
                    final int code = c.getResponseCode();
                    if (code == 416) break; // past the end
                    if (code >= 400) throw new IOException("HTTP " + code);
                    long got = 0;
                    try (InputStream in = c.getInputStream()) {
                        final byte[] buf = new byte[32 * 1024];
                        int n;
                        while ((n = in.read(buf)) != -1) {
                            os.write(buf, 0, n);
                            got += n;
                        }
                    }
                    pos += got;
                    if (got < CHUNK) break;
                } finally {
                    c.disconnect();
                }
                if (pos > 100L * 1024 * 1024) throw new IOException("Audio too large");
            }
        }
        if (pos == 0) throw new IOException("Empty download");
        return pos;
    }
}
