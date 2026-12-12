import org.excalibur.elo.Protocolo;

import java.io.ByteArrayInputStream;
import java.nio.charset.StandardCharsets;

/** Testes das partes puras do app do Elo, rodados com o java do Mac (tools/elo-android.sh --testar). */
public final class ProtocoloTeste {
    static int ok = 0;

    static void confere(boolean cond, String nome) {
        if (!cond) throw new AssertionError("falhou: " + nome);
        ok++;
    }

    public static void main(String[] a) throws Exception {
        Protocolo.Convite c = Protocolo.lerConvite("http://192.168.0.9:8787/#s=abc_DEF-1&k=Zz09xY");
        confere(c != null && c.host.equals("192.168.0.9") && c.porta == 8787 && c.sid.equals("abc_DEF-1") && c.segredo.equals("Zz09xY"), "convite do QR");
        c = Protocolo.lerConvite("excalibur-elo://parear?h=10.0.0.5%3A8788&s=s1&k=k1");
        confere(c != null && c.host.equals("10.0.0.5") && c.porta == 8788, "convite pelo link do app");
        confere(Protocolo.lerConvite("http://8.8.8.8:8787/#s=a&k=b") == null, "endereço da internet recusado");
        confere(Protocolo.lerConvite("https://192.168.0.9:8787/#s=a&k=b") == null, "outro esquema recusado");
        confere(Protocolo.lerConvite("http://192.168.0.9:8787/#s=a<b&k=c") == null, "segredo com caractere estranho recusado");
        confere(Protocolo.lerConvite("http://192.168.0.9/#s=a&k=b") == null, "sem porta recusado");
        confere(Protocolo.lerConvite(null) == null && Protocolo.lerConvite("lixo") == null, "lixo recusado");
        confere(Protocolo.redeLocal("172.16.4.2") && !Protocolo.redeLocal("172.32.0.1") && Protocolo.redeLocal("169.254.1.1"), "faixas privadas");

        // RFC 6455, seção 1.3: o exemplo oficial do aperto de mão
        confere(Protocolo.aceite("dGhlIHNhbXBsZSBub25jZQ==").equals("s3pPLMBiTxaQ9kYGzzhZRbK+xOo="), "Sec-WebSocket-Accept do exemplo da RFC");

        byte[] mascara = {0x37, (byte) 0xfa, 0x21, 0x3d};
        byte[] q = Protocolo.quadro(0x1, "Hello".getBytes(StandardCharsets.UTF_8), mascara);
        // RFC 6455, seção 5.7: "Hello" mascarado
        byte[] esperado = {(byte) 0x81, (byte) 0x85, 0x37, (byte) 0xfa, 0x21, 0x3d, 0x7f, (byte) 0x9f, 0x4d, 0x51, 0x58};
        confere(java.util.Arrays.equals(q, esperado), "quadro mascarado do exemplo da RFC");
        Protocolo.Quadro lido = Protocolo.lerQuadro(new ByteArrayInputStream(q), 1024);
        confere(lido.fim && lido.opcode == 1 && new String(lido.dados, StandardCharsets.UTF_8).equals("Hello"), "lê o próprio quadro");
        byte[] grande = new byte[70_000];
        Protocolo.Quadro g = Protocolo.lerQuadro(new ByteArrayInputStream(Protocolo.quadro(0x1, grande, mascara)), Protocolo.MAX_PACOTE);
        confere(g.dados.length == 70_000, "tamanho de 64 bits");
        Protocolo.Quadro m = Protocolo.lerQuadro(new ByteArrayInputStream(Protocolo.quadro(0x1, new byte[300], mascara)), 1024);
        confere(m.dados.length == 300, "tamanho de 16 bits");
        boolean recusou = false;
        try { Protocolo.lerQuadro(new ByteArrayInputStream(Protocolo.quadro(0x1, new byte[2000], mascara)), 1024); } catch (java.io.IOException e) { recusou = true; }
        confere(recusou, "recusa pacote acima do limite");
        byte[] servidor = {(byte) 0x81, 0x02, 'o', 'i'}; // servidor não mascara
        confere(new String(Protocolo.lerQuadro(new ByteArrayInputStream(servidor), 10).dados, StandardCharsets.UTF_8).equals("oi"), "quadro sem máscara");

        confere(Protocolo.json("a\"b\\c\nd\u0001").equals("\"a\\\"b\\\\c\\nd\\u0001\""), "escape de JSON");
        confere(Protocolo.espera(0) == 2_000 && Protocolo.espera(1) == 4_000 && Protocolo.espera(30) == 300_000, "espera crescente com teto");
        confere(Protocolo.idCurto("0|com.whatsapp|1|x|10123").length() == 17 && Protocolo.idCurto("a").equals(Protocolo.idCurto("a")), "id curto estável");
        confere(Protocolo.corta("ab😀", 3).equals("ab"), "não parte emoji ao cortar");
        confere(Protocolo.motivo("token").contains("desvinculado"), "motivo em português");
        System.out.println("ok: " + ok + " verificações");
    }
}
