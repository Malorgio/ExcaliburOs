package org.excalibur.elo;

import android.app.Activity;
import android.content.Intent;
import android.os.Bundle;
import android.widget.Toast;

/** Compartilhar › Excalibur, de qualquer app: o texto vai para a área de transferência do computador (decisão #212). */
public final class Compartilhar extends Activity {
    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        Intent i = getIntent();
        CharSequence t = i == null ? null : i.getCharSequenceExtra(Intent.EXTRA_TEXT);
        if (t == null || t.toString().trim().isEmpty()) {
            Toast.makeText(this, "Nada para mandar.", Toast.LENGTH_SHORT).show();
        } else if (EloService.enviar("{\"type\":\"clipboard\",\"text\":" + Protocolo.json(Protocolo.corta(t, 100_000)) + "}")) {
            Toast.makeText(this, "Enviado ao computador.", Toast.LENGTH_SHORT).show();
        } else {
            Toast.makeText(this, "O Elo não está conectado ao computador.", Toast.LENGTH_LONG).show();
        }
        finish();
    }
}
