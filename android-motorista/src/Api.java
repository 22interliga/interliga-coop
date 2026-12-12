package br.com.interligacoop.motorista;

import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import org.json.JSONObject;
import org.json.JSONArray;

final class Api {
    static final class Reject extends Exception {
        final int status;
        Reject(int status, String message) { super(message); this.status = status; }
    }
    static String validar(String texto) {
        URI uri = URI.create(texto.trim());
        String host = uri.getHost();
        boolean local = "127.0.0.1".equals(host) || "localhost".equals(host);
        String path = uri.getPath();
        if (host == null || uri.getUserInfo() != null || uri.getFragment() != null || uri.getQuery() != null ||
            !(path.isEmpty() || path.equals("/")) ||
            !("https".equals(uri.getScheme()) || (local && "http".equals(uri.getScheme()))))
            throw new IllegalArgumentException("Use HTTPS ou o endereço local do piloto via USB.");
        return texto.trim().replaceFirst("/$", "");
    }
    static JSONObject call(String base, String path, String token, JSONObject data) throws Exception {
        String result=request(base,path,token,data);
        return result.equals("null") ? null : new JSONObject(result);
    }
    static JSONArray list(String base,String path,String token) throws Exception {
        return new JSONArray(request(base,path,token,null));
    }
    private static String request(String base, String path, String token, JSONObject data) throws Exception {
        HttpURLConnection conn = (HttpURLConnection) URI.create(base + path).toURL().openConnection();
        conn.setInstanceFollowRedirects(false);
        conn.setConnectTimeout(4500);
        conn.setReadTimeout(4500);
        if (token != null) conn.setRequestProperty("Authorization", "Bearer " + token);
        try {
            if (data != null) {
                conn.setRequestMethod("POST");
                conn.setDoOutput(true);
                conn.setRequestProperty("Content-Type", "application/json");
                try (var out = conn.getOutputStream()) { out.write(data.toString().getBytes(StandardCharsets.UTF_8)); }
            }
            int status = conn.getResponseCode();
            try (InputStream in = status < 400 ? conn.getInputStream() : conn.getErrorStream()) {
                String text = in == null ? "" : new String(in.readNBytes(32768), StandardCharsets.UTF_8);
                if (status < 200 || status >= 300) {
                    String message = "Servidor retornou HTTP " + status;
                    try { message = new JSONObject(text).optString("error", message); } catch (Exception ignored) {}
                    throw new Reject(status, message);
                }
                return text;
            }
        } finally { conn.disconnect(); }
    }
}
