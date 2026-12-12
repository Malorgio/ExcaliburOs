package org.excalibur.elo;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.ComponentName;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Typeface;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.text.InputType;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

/**
 * Tela do Elo no celular (decisão #212): situação da conexão, parear (pelo link que a página do QR passa, ou colando o
 * endereço), liberar o acesso às notificações, mandar a área de transferência e desvincular. Montada em código, sem
 * layouts nem bibliotecas: o app inteiro cabe em poucas dezenas de KB.
 */
public final class MainActivity extends Activity {
    private TextView situacao, acesso;
    private Button parear, notif, area, desvincular, ligar;
    private Guarda guarda;

    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        guarda = new Guarda(this);
        EloService.canais(this);
        setContentView(montar());
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[] {Manifest.permission.POST_NOTIFICATIONS}, 1);
        }
        abrirLink(getIntent());
    }

    @Override
    protected void onNewIntent(Intent i) {
        super.onNewIntent(i);
        abrirLink(i);
    }

    @Override
    protected void onResume() {
        super.onResume();
        EloService.aoMudar = () -> runOnUiThread(this::pintar);
        pintar();
    }

    @Override
    protected void onPause() {
        EloService.aoMudar = null;
        super.onPause();
    }

    /** excalibur-elo://parear?h=…&s=…&k=… (vem da página do QR) ou o endereço http do próprio QR. */
    private void abrirLink(Intent i) {
        Uri u = i == null ? null : i.getData();
        if (u == null) return;
        Protocolo.Convite c = Protocolo.lerConvite(u.toString());
        setIntent(new Intent(this, MainActivity.class)); // o segredo não fica na intenção (nem volta ao girar a tela)
        if (c == null) {
            Toast.makeText(this, "Este link de pareamento não serve. Gere um código novo no Excalibur.", Toast.LENGTH_LONG).show();
            return;
        }
        pareando(c);
    }

    private void pareando(Protocolo.Convite c) {
        EloService.convite = c;
        EloService.ligar(this);
        pintar();
    }

    // ------------------------------------------------------------ tela

    private View montar() {
        int p = dp(20);
        LinearLayout col = new LinearLayout(this);
        col.setOrientation(LinearLayout.VERTICAL);
        col.setPadding(p, p, p, p);
        TextView titulo = new TextView(this);
        titulo.setText("Elo");
        titulo.setTextSize(TypedValue.COMPLEX_UNIT_SP, 30);
        titulo.setTypeface(Typeface.DEFAULT_BOLD);
        col.addView(titulo);
        situacao = texto(col, 17);
        situacao.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        ligar = botao(col, "Conectar agora", v -> { EloService.ligar(this); pintar(); });
        parear = botao(col, "Parear com um código", v -> pedirLink());
        acesso = texto(col, 15);
        notif = botao(col, "Permitir ler as notificações", v -> startActivity(new Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS)));
        area = botao(col, "Mandar a área de transferência ao computador", v -> mandarArea());
        TextView ajuda = texto(col, 14);
        ajuda.setText("Como parear: no Excalibur, abra o Elo e toque em Parear celular. Aponte a câmera deste celular para o "
                + "código e, na página que abrir, toque em Abrir no app Elo.\n\nO Elo fala só com o seu computador, pela rede "
                + "local; nada passa pela internet. Para mandar um texto de qualquer app, use Compartilhar › Excalibur.");
        desvincular = botao(col, "Desvincular este celular", v -> confirmarDesvincular());
        ScrollView sv = new ScrollView(this);
        sv.addView(col);
        // Android 15 desenha o app por baixo das barras do sistema: o recuo vem delas (barra de status, gestos)
        sv.setOnApplyWindowInsetsListener((v, ins) -> {
            col.setPadding(p + ins.getSystemWindowInsetLeft(), p + ins.getSystemWindowInsetTop(), p + ins.getSystemWindowInsetRight(), p + ins.getSystemWindowInsetBottom());
            return ins;
        });
        return sv;
    }

    private void pintar() {
        if (situacao == null) return;
        boolean pareado = guarda.pareado(), conectado = EloService.conectado();
        situacao.setText(pareado || EloService.convite != null ? EloService.situacao
                : "Não pareado. Pareie pelo código do Elo no Excalibur.");
        ligar.setVisibility(pareado && !conectado ? View.VISIBLE : View.GONE);
        boolean lendo = notificacoesLiberadas();
        acesso.setText(lendo ? "Notificações: o Elo pode lê-las e mandar ao computador."
                : "Notificações: ainda não liberadas. Sem isso, mensagens e avisos não chegam ao computador.");
        notif.setText(lendo ? "Escolher o acesso às notificações" : "Permitir ler as notificações");
        area.setEnabled(conectado);
        desvincular.setVisibility(pareado ? View.VISIBLE : View.GONE);
    }

    private boolean notificacoesLiberadas() {
        String lista = Settings.Secure.getString(getContentResolver(), "enabled_notification_listeners");
        return lista != null && lista.contains(new ComponentName(this, Notificacoes.class).flattenToString());
    }

    private void pedirLink() {
        EditText campo = new EditText(this);
        campo.setHint("http://192.168.…/#s=…&k=…");
        campo.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        new AlertDialog.Builder(this)
                .setTitle("Parear com um código")
                .setMessage("Se a câmera abriu o endereço do código no navegador em vez de oferecer o app, copie esse endereço da barra do navegador e cole aqui.")
                .setView(campo)
                .setPositiveButton("Parear", (d, w) -> {
                    Protocolo.Convite c = Protocolo.lerConvite(campo.getText().toString());
                    if (c == null) Toast.makeText(this, "Endereço não reconhecido. Ele começa com http:// e tem #s= e &k=.", Toast.LENGTH_LONG).show();
                    else pareando(c);
                })
                .setNegativeButton("Cancelar", null)
                .show();
    }

    private void mandarArea() {
        ClipboardManager cb = getSystemService(ClipboardManager.class);
        ClipData c = cb.getPrimaryClip(); // o Android só deixa ler com o app na frente
        CharSequence t = c == null || c.getItemCount() == 0 ? null : c.getItemAt(0).coerceToText(this);
        if (t == null || t.toString().trim().isEmpty()) {
            Toast.makeText(this, "A área de transferência está vazia.", Toast.LENGTH_SHORT).show();
            return;
        }
        boolean ok = EloService.enviar("{\"type\":\"clipboard\",\"text\":" + Protocolo.json(Protocolo.corta(t, 100_000)) + "}");
        Toast.makeText(this, ok ? "Enviado ao computador." : "O Elo não está conectado.", Toast.LENGTH_SHORT).show();
    }

    private void confirmarDesvincular() {
        new AlertDialog.Builder(this)
                .setTitle("Desvincular este celular?")
                .setMessage("O Elo para e esquece este computador. Para usar de novo, será preciso parear outra vez. "
                        + "No Excalibur, o aparelho continua na lista até você desvincular lá também.")
                .setPositiveButton("Desvincular", (d, w) -> {
                    EloService.desligar(this);
                    guarda.esquecer();
                    EloService.situacao = "Desligado";
                    pintar();
                })
                .setNegativeButton("Cancelar", null)
                .show();
    }

    private TextView texto(LinearLayout col, int sp) {
        TextView t = new TextView(this);
        t.setTextSize(TypedValue.COMPLEX_UNIT_SP, sp);
        t.setPadding(0, dp(14), 0, 0);
        col.addView(t);
        return t;
    }

    private Button botao(LinearLayout col, String rotulo, View.OnClickListener aoTocar) {
        Button b = new Button(this);
        b.setText(rotulo);
        b.setAllCaps(false);
        b.setGravity(Gravity.CENTER);
        b.setOnClickListener(aoTocar);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        lp.topMargin = dp(10);
        col.addView(b, lp);
        return b;
    }

    private int dp(int v) {
        return Math.round(v * getResources().getDisplayMetrics().density);
    }
}
