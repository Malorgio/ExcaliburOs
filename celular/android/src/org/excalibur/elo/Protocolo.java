package org.excalibur.elo;

import java.io.ByteArrayOutputStream;
import java.io.EOFException;
import java.io.IOException;
import java.io.InputStream;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Partes puras do app do Elo (decisão #212), sem nada do Android: dá para testar com `java` no Mac
 * (tools/elo-android.sh --testar). Convite do QR, quadros do WebSocket (RFC 6455, lado cliente), JSON mínimo de saída
 * e espera entre tentativas.
 */
public final class Protocolo {
    private Protocolo() {}

    public static final String GUID_WS = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
    public static final int MAX_PACOTE = 256 * 1024; // o mesmo limite do Excalibur (elo.rs)

    /** Convite lido do QR: onde o Excalibur está e o segredo de uso único. */
    public static final class Convite {
        public final String host;
        public final int porta;
        public final String sid;
        public final String segredo;

        Convite(String host, int porta, String sid, String segredo) {
            this.host = host;
            this.porta = porta;
            this.sid = sid;
            this.segredo = segredo;
        }
    }

    /**
     * Aceita o endereço do QR (`http://192.168.0.9:8787/#s=…&k=…`) ou o link que a página do celular passa ao app
     * (`excalibur-elo://parear?h=192.168.0.9:8787&s=…&k=…`). Só endereços de rede local; devolve null se não servir.
     */
    public static Convite lerConvite(String texto) {
        if (texto == null) return null;
        texto = texto.trim();
        try {
            URI u = new URI(texto);
            String esquema = u.getScheme() == null ? "" : u.getScheme().toLowerCase();
            String hostPorta;
            Map<String, String> q;
            if (esquema.equals("http")) {
                hostPorta = u.getRawAuthority();
                q = parametros(u.getRawFragment());
            } else if (esquema.equals("excalibur-elo")) {
                q = parametros(u.getRawQuery());
                hostPorta = q.get("h");
            } else {
                return null;
            }
            String sid = q.get("s"), k = q.get("k");
            if (hostPorta == null || sid == null || k == null || !token(sid, 64) || !token(k, 64)) return null;
            int dois = hostPorta.lastIndexOf(':');
            if (dois <= 0) return null;
            String host = hostPorta.substring(0, dois);
            int porta = Integer.parseInt(hostPorta.substring(dois + 1));
            if (porta < 1 || porta > 65535 || !redeLocal(host)) return null;
            return new Convite(host, porta, sid, k);
        } catch (Exception e) {
            return null;
        }
    }

    static Map<String, String> parametros(String s) throws java.io.UnsupportedEncodingException {
        Map<String, String> m = new LinkedHashMap<>();
        if (s == null) return m;
        for (String par : s.split("&")) {
            int i = par.indexOf('=');
            if (i > 0) m.put(par.substring(0, i), java.net.URLDecoder.decode(par.substring(i + 1), "UTF-8"));
        }
        return m;
    }

    /** Só letras, números, - e _ (o base64url que o Excalibur gera). */
    static boolean token(String s, int max) {
        if (s.isEmpty() || s.length() > max) return false;
        for (char c : s.toCharArray()) {
            if (!(Character.isLetterOrDigit(c) && c < 128) && c != '-' && c != '_') return false;
        }
        return true;
    }

    /** IPv4 privado (10/8, 172.16/12, 192.168/16, 169.254/16) — o Elo nunca fala com a internet. */
    public static boolean redeLocal(String host) {
        String[] p = host.split("\\.");
        if (p.length != 4) return false;
        int[] n = new int[4];
        for (int i = 0; i < 4; i++) {
            if (p[i].isEmpty() || p[i].length() > 3) return false;
            for (char c : p[i].toCharArray()) if (c < '0' || c > '9') return false;
            n[i] = Integer.parseInt(p[i]);
            if (n[i] > 255) return false;
        }
        return n[0] == 10 || (n[0] == 172 && n[1] >= 16 && n[1] <= 31) || (n[0] == 192 && n[1] == 168) || (n[0] == 169 && n[1] == 254);
    }

    // ------------------------------------------------------------ WebSocket (cliente)

    /** Valor esperado em Sec-WebSocket-Accept para a chave enviada. */
    public static String aceite(String chave) {
        try {
            byte[] h = MessageDigest.getInstance("SHA-1").digest((chave + GUID_WS).getBytes(StandardCharsets.US_ASCII));
            return Base64.getEncoder().encodeToString(h);
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    /** Monta um quadro do cliente (sempre mascarado, como a RFC exige), com FIN. */
    public static byte[] quadro(int opcode, byte[] dados, byte[] mascara) {
        ByteArrayOutputStream o = new ByteArrayOutputStream(dados.length + 14);
        o.write(0x80 | (opcode & 0x0f));
        int n = dados.length;
        if (n < 126) {
            o.write(0x80 | n);
        } else if (n <= 0xffff) {
            o.write(0x80 | 126);
            o.write(n >>> 8);
            o.write(n & 0xff);
        } else {
            o.write(0x80 | 127);
            for (int i = 7; i >= 0; i--) o.write((int) (((long) n >>> (8 * i)) & 0xff));
        }
        o.write(mascara, 0, 4);
        for (int i = 0; i < n; i++) o.write(dados[i] ^ mascara[i & 3]);
        return o.toByteArray();
    }

    /** Quadro lido do servidor. */
    public static final class Quadro {
        public final boolean fim;
        public final int opcode;
        public final byte[] dados;

        Quadro(boolean fim, int opcode, byte[] dados) {
            this.fim = fim;
            this.opcode = opcode;
            this.dados = dados;
        }
    }

    /** Lê um quadro (o servidor não mascara; se mascarar, tira a máscara). Recusa acima de `max` bytes. */
    public static Quadro lerQuadro(InputStream in, int max) throws IOException {
        int b0 = lerByte(in), b1 = lerByte(in);
        long n = b1 & 0x7f;
        if (n == 126) n = ((long) lerByte(in) << 8) | lerByte(in);
        else if (n == 127) {
            n = 0;
            for (int i = 0; i < 8; i++) n = (n << 8) | lerByte(in);
        }
        if (n < 0 || n > max) throw new IOException("pacote grande demais: " + n);
        byte[] m = null;
        if ((b1 & 0x80) != 0) {
            m = new byte[4];
            lerTudo(in, m);
        }
        byte[] d = new byte[(int) n];
        lerTudo(in, d);
        if (m != null) for (int i = 0; i < d.length; i++) d[i] ^= m[i & 3];
        return new Quadro((b0 & 0x80) != 0, b0 & 0x0f, d);
    }

    static int lerByte(InputStream in) throws IOException {
        int b = in.read();
        if (b < 0) throw new EOFException();
        return b;
    }

    static void lerTudo(InputStream in, byte[] d) throws IOException {
        int lido = 0;
        while (lido < d.length) {
            int r = in.read(d, lido, d.length - lido);
            if (r < 0) throw new EOFException();
            lido += r;
        }
    }

    // ------------------------------------------------------------ JSON de saída e espera

    /** Texto em JSON (aspas, barras e controles escapados). */
    public static String json(String s) {
        StringBuilder b = new StringBuilder(s.length() + 8).append('"');
        for (char c : s.toCharArray()) {
            switch (c) {
                case '"': b.append("\\\""); break;
                case '\\': b.append("\\\\"); break;
                case '\n': b.append("\\n"); break;
                case '\r': b.append("\\r"); break;
                case '\t': b.append("\\t"); break;
                default:
                    if (c < 0x20 || c == 0x2028 || c == 0x2029) b.append(String.format("\\u%04x", (int) c));
                    else b.append(c);
            }
        }
        return b.append('"').toString();
    }

    /** Espera antes da tentativa `n` (0, 1, 2…): 2 s, 4 s, 8 s… até 5 minutos. */
    public static long espera(int n) {
        return Math.min(300_000L, 2_000L << Math.min(n, 20));
    }

    /** Id curto e estável para a conversa (a chave da notificação pode passar dos 80 caracteres que o Excalibur aceita). */
    public static String idCurto(String chave) {
        try {
            byte[] h = MessageDigest.getInstance("SHA-256").digest(chave.getBytes(StandardCharsets.UTF_8));
            StringBuilder b = new StringBuilder("n");
            for (int i = 0; i < 8; i++) b.append(String.format("%02x", h[i]));
            return b.toString();
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    /** Recusa do Excalibur em português (os mesmos motivos da página do celular). */
    public static String motivo(String r) {
        switch (r == null ? "" : r) {
            case "expirada": return "O código expirou. No Excalibur, gere um novo e escaneie de novo.";
            case "ja-usada": return "Este código já foi usado. Gere um novo no Excalibur.";
            case "tentativas": return "Tentativas demais com este código. Gere um novo no Excalibur.";
            case "invalido": return "O código não confere. Gere um novo no Excalibur.";
            case "sem-sessao": return "Não há pareamento aberto no Excalibur. Abra o Elo lá e toque em Parear celular.";
            case "token": return "Este celular foi desvinculado no Excalibur. Para usar de novo, pareie outra vez.";
            default: return "O computador recusou a conexão.";
        }
    }

    /** Corta texto em `max` caracteres sem partir um par substituto (emoji). */
    public static String corta(CharSequence s, int max) {
        if (s == null) return "";
        String t = s.toString();
        if (t.length() <= max) return t;
        int fim = max;
        if (Character.isHighSurrogate(t.charAt(fim - 1))) fim--;
        return t.substring(0, fim);
    }
}
