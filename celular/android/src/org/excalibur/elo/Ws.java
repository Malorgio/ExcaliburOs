package org.excalibur.elo;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.Base64;
import java.util.Locale;

/**
 * Cliente WebSocket mínimo (RFC 6455) só com a biblioteca padrão: o Android não traz um, e uma biblioteca inteira
 * para isto pesaria mais que o app (decisão #212). Texto, ping/pong e fechamento; sem extensões nem compressão.
 * Uma thread lê; `enviar` pode ser chamado de qualquer thread.
 */
public final class Ws {
    public interface Ouvinte {
        void texto(String t);

        void fechou(String motivo);
    }

    private final SecureRandom rnd = new SecureRandom();
    private Socket sock;
    private OutputStream out;
    private volatile boolean aberto;

    /** Conecta e faz o aperto de mão; depois chama `ouvinte` numa thread própria até a conexão cair. */
    public void conectar(String host, int porta, String caminho, Ouvinte ouvinte) throws IOException {
        sock = new Socket();
        sock.connect(new InetSocketAddress(host, porta), 5_000);
        sock.setSoTimeout(90_000); // o Excalibur manda ping a cada 20 s: 90 s sem nada = conexão morta
        sock.setTcpNoDelay(true);
        out = sock.getOutputStream();
        InputStream in = new BufferedInputStream(sock.getInputStream());
        byte[] k = new byte[16];
        rnd.nextBytes(k);
        String chave = Base64.getEncoder().encodeToString(k);
        String pedido = "GET " + caminho + " HTTP/1.1\r\n"
                + "Host: " + host + ":" + porta + "\r\n"
                + "Origin: http://" + host + ":" + porta + "\r\n" // o Excalibur só aceita a origem dele mesmo
                + "Upgrade: websocket\r\nConnection: Upgrade\r\n"
                + "Sec-WebSocket-Key: " + chave + "\r\nSec-WebSocket-Version: 13\r\n\r\n";
        out.write(pedido.getBytes(StandardCharsets.US_ASCII));
        out.flush();
        String cab = lerCabecalho(in);
        if (!cab.startsWith("HTTP/1.1 101")) throw new IOException("o computador recusou: " + cab.split("\r\n")[0]);
        String esperado = Protocolo.aceite(chave);
        boolean ok = false;
        for (String linha : cab.split("\r\n")) {
            int i = linha.indexOf(':');
            if (i > 0 && linha.substring(0, i).trim().toLowerCase(Locale.ROOT).equals("sec-websocket-accept")
                    && linha.substring(i + 1).trim().equals(esperado)) ok = true;
        }
        if (!ok) throw new IOException("aceite do WebSocket não confere");
        aberto = true;
        Thread t = new Thread(() -> ler(in, ouvinte), "elo-ws");
        t.setDaemon(true);
        t.start();
    }

    private static String lerCabecalho(InputStream in) throws IOException {
        ByteArrayOutputStream b = new ByteArrayOutputStream();
        int ultimos = 0; // os 4 últimos bytes lidos; o cabeçalho acaba em \r\n\r\n
        while (ultimos != 0x0d0a0d0a) {
            int c = in.read();
            if (c < 0) throw new IOException("conexão fechada no aperto de mão");
            b.write(c);
            ultimos = (ultimos << 8) | c;
            if (b.size() > 8192) throw new IOException("cabeçalho grande demais");
        }
        return b.toString("ISO-8859-1");
    }

    private void ler(InputStream in, Ouvinte ouvinte) {
        String motivo = "fechado";
        ByteArrayOutputStream partes = new ByteArrayOutputStream();
        try {
            while (aberto) {
                Protocolo.Quadro q = Protocolo.lerQuadro(in, Protocolo.MAX_PACOTE);
                switch (q.opcode) {
                    case 0x1: // texto
                    case 0x0: // continuação
                        partes.write(q.dados);
                        if (partes.size() > Protocolo.MAX_PACOTE) throw new IOException("mensagem grande demais");
                        if (q.fim) {
                            ouvinte.texto(partes.toString("UTF-8"));
                            partes.reset();
                        }
                        break;
                    case 0x8: // fechar
                        mandar(0x8, new byte[0]);
                        aberto = false;
                        break;
                    case 0x9: // ping
                        mandar(0xA, q.dados);
                        break;
                    default: // pong e binário: nada
                        break;
                }
            }
        } catch (IOException e) {
            motivo = e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage();
        } finally {
            fechar();
            ouvinte.fechou(motivo);
        }
    }

    public boolean aberto() {
        return aberto;
    }

    /** Manda texto; devolve false se a conexão já caiu. */
    public boolean enviar(String texto) {
        try {
            mandar(0x1, texto.getBytes(StandardCharsets.UTF_8));
            return true;
        } catch (IOException e) {
            fechar();
            return false;
        }
    }

    private synchronized void mandar(int opcode, byte[] dados) throws IOException {
        if (out == null) throw new IOException("não conectado");
        byte[] m = new byte[4];
        rnd.nextBytes(m);
        out.write(Protocolo.quadro(opcode, dados, m));
        out.flush();
    }

    public void fechar() {
        aberto = false;
        try {
            if (sock != null) sock.close();
        } catch (IOException ignorado) {
            // já fechado
        }
    }
}
