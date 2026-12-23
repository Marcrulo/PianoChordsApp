package com.pianochords.app.ytaudio;

import androidx.annotation.NonNull;

import org.schabi.newpipe.extractor.downloader.Downloader;
import org.schabi.newpipe.extractor.downloader.Request;
import org.schabi.newpipe.extractor.downloader.Response;
import org.schabi.newpipe.extractor.exceptions.ReCaptchaException;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.zip.GZIPInputStream;

/** Minimal NewPipeExtractor downloader on top of HttpURLConnection (no extra dependencies). */
final class UrlConnectionDownloader extends Downloader {
    static final String USER_AGENT =
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:140.0) Gecko/20100101 Firefox/140.0";

    @Override
    public Response execute(@NonNull final Request request) throws IOException, ReCaptchaException {
        final HttpURLConnection c = (HttpURLConnection) new URL(request.url()).openConnection();
        c.setConnectTimeout(15_000);
        c.setReadTimeout(30_000);
        c.setInstanceFollowRedirects(true);
        c.setRequestMethod(request.httpMethod());
        c.setRequestProperty("User-Agent", USER_AGENT);
        for (final Map.Entry<String, List<String>> h : request.headers().entrySet()) {
            boolean first = true;
            for (final String v : h.getValue()) {
                if (first) c.setRequestProperty(h.getKey(), v);
                else c.addRequestProperty(h.getKey(), v);
                first = false;
            }
        }
        final byte[] data = request.dataToSend();
        if (data != null) {
            c.setDoOutput(true);
            try (OutputStream out = c.getOutputStream()) {
                out.write(data);
            }
        }
        try {
            final int code = c.getResponseCode();
            if (code == 429) {
                throw new ReCaptchaException("reCaptcha challenge requested", request.url());
            }
            String body = "";
            if (!"HEAD".equals(request.httpMethod())) {
                InputStream in = code >= 400 ? c.getErrorStream() : c.getInputStream();
                if (in != null) {
                    if ("gzip".equalsIgnoreCase(c.getContentEncoding())) in = new GZIPInputStream(in);
                    body = new String(readAll(in), StandardCharsets.UTF_8);
                }
            }
            final Map<String, List<String>> headers = new HashMap<>();
            for (final Map.Entry<String, List<String>> e : c.getHeaderFields().entrySet()) {
                if (e.getKey() != null) headers.put(e.getKey(), e.getValue());
            }
            return new Response(code, c.getResponseMessage(), headers, body, c.getURL().toString());
        } finally {
            c.disconnect();
        }
    }

    static byte[] readAll(final InputStream in) throws IOException {
        try (InputStream is = in; ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            final byte[] buf = new byte[16 * 1024];
            int n;
            while ((n = is.read(buf)) != -1) out.write(buf, 0, n);
            return out.toByteArray();
        }
    }
}
