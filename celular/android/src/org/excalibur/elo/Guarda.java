package org.excalibur.elo;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;

import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.Base64;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/**
 * O que o app guarda: onde está o Excalibur, o id deste celular e o token de reconexão. O token (256 bits, a única
 * credencial) fica cifrado com uma chave AES do Android Keystore, que não sai do aparelho; o resto é só endereço.
 * Um convite do QR ainda não usado fica só na memória do processo (vale 2 minutos e uma vez).
 */
final class Guarda {
    private static final String ARQ = "elo", CHAVE = "elo-token";
    private final SharedPreferences p;

    Guarda(Context c) {
        p = c.getSharedPreferences(ARQ, Context.MODE_PRIVATE);
    }

    String host() { return p.getString("host", null); }
    int porta() { return p.getInt("porta", 0); }
    String id() { return p.getString("id", null); }
    boolean pareado() { return id() != null && host() != null && token() != null; }

    void salvarEndereco(String host, int porta) {
        p.edit().putString("host", host).putInt("porta", porta).apply();
    }

    void salvarAparelho(String id, String token) {
        p.edit().putString("id", id).putString("token", cifrar(token)).apply();
    }

    String token() {
        String t = p.getString("token", null);
        return t == null ? null : decifrar(t);
    }

    void esquecer() {
        p.edit().clear().apply();
        try {
            KeyStore ks = KeyStore.getInstance("AndroidKeyStore");
            ks.load(null);
            ks.deleteEntry(CHAVE);
        } catch (Exception ignorado) {
            // sem chave: nada a apagar
        }
    }

    private static SecretKey chave() throws Exception {
        KeyStore ks = KeyStore.getInstance("AndroidKeyStore");
        ks.load(null);
        if (ks.containsAlias(CHAVE)) return ((KeyStore.SecretKeyEntry) ks.getEntry(CHAVE, null)).getSecretKey();
        KeyGenerator g = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        g.init(new KeyGenParameterSpec.Builder(CHAVE, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build());
        return g.generateKey();
    }

    private static String cifrar(String texto) {
        try {
            Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
            c.init(Cipher.ENCRYPT_MODE, chave());
            byte[] iv = c.getIV(), d = c.doFinal(texto.getBytes(StandardCharsets.UTF_8));
            return Base64.getEncoder().encodeToString(iv) + ":" + Base64.getEncoder().encodeToString(d);
        } catch (Exception e) {
            throw new IllegalStateException("não deu para proteger o token: " + e.getMessage(), e);
        }
    }

    private static String decifrar(String guardado) {
        try {
            String[] partes = guardado.split(":", 2);
            Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
            c.init(Cipher.DECRYPT_MODE, chave(), new GCMParameterSpec(128, Base64.getDecoder().decode(partes[0])));
            return new String(c.doFinal(Base64.getDecoder().decode(partes[1])), StandardCharsets.UTF_8);
        } catch (Exception e) {
            return null; // chave perdida (restauração de backup, troca de aparelho): é preciso parear de novo
        }
    }
}
