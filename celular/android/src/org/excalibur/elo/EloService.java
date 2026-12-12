package org.excalibur.elo;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.BroadcastReceiver;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.ServiceInfo;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.NetworkRequest;
import android.os.BatteryManager;
import android.os.Build;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.IBinder;

import org.json.JSONObject;

/**
 * Mantém a conexão com o Excalibur (decisão #212). Serviço em primeiro plano, com um aviso fixo que diz que o Elo
 * está ligado e tem o botão Desligar: o Android exige isso para manter a conexão com a tela apagada, e o usuário vê.
 * Tenta de novo com espera crescente (2 s … 5 min) e na hora em que o Wi‑Fi volta. O Excalibur só abre a porta quando
 * o usuário liga o Elo lá (ou o "Elo automático" vê este celular na rede), então falhar é o caso comum: não gasta
 * bateria tentando sem parar.
 */
public final class EloService extends Service {
    static final String CANAL_FIXO = "elo-ligado", CANAL_AVISOS = "elo-avisos";
    static final String DESLIGAR = "org.excalibur.elo.DESLIGAR";
    private static final int AVISO_FIXO = 1;

    /** Convite do QR ainda não usado (só na memória; vale uma vez). */
    static volatile Protocolo.Convite convite;
    /** Situação para a tela do app. */
    static volatile String situacao = "Desligado";
    static volatile Runnable aoMudar;
    private static volatile EloService eu;

    private Guarda guarda;
    private HandlerThread fio;
    private Handler h;
    private Ws ws;
    private volatile boolean pareadoAgora;
    private int tentativa;
    private int ultimaBateria = -1;
    private boolean ultimoCarregando;
    private ConnectivityManager.NetworkCallback rede;
    private final BroadcastReceiver bateria = new BroadcastReceiver() {
        @Override
        public void onReceive(Context c, Intent i) {
            int nivel = i.getIntExtra(BatteryManager.EXTRA_LEVEL, -1), escala = i.getIntExtra(BatteryManager.EXTRA_SCALE, 100);
            int st = i.getIntExtra(BatteryManager.EXTRA_STATUS, -1);
            boolean carregando = st == BatteryManager.BATTERY_STATUS_CHARGING || st == BatteryManager.BATTERY_STATUS_FULL;
            int pct = nivel < 0 || escala <= 0 ? -1 : Math.round(100f * nivel / escala);
            if (pct != ultimaBateria || carregando != ultimoCarregando) {
                ultimaBateria = pct;
                ultimoCarregando = carregando;
                mandarStatus();
            }
        }
    };

    static void ligar(Context c) {
        Intent i = new Intent(c, EloService.class);
        if (Build.VERSION.SDK_INT >= 26) c.startForegroundService(i);
        else c.startService(i);
    }

    static void desligar(Context c) {
        c.stopService(new Intent(c, EloService.class));
    }

    /**
     * Manda um evento ao computador; false se não estiver conectado. A escrita vai para a thread da conexão: quem
     * chama pode ser a thread principal (notificações, botões), onde o Android proíbe rede.
     */
    static boolean enviar(String json) {
        EloService s = eu;
        if (s == null || s.ws == null || !s.pareadoAgora) return false;
        s.h.post(() -> { Ws w = s.ws; if (w != null) w.enviar(json); });
        return true;
    }

    static boolean conectado() {
        EloService s = eu;
        return s != null && s.pareadoAgora;
    }

    @Override
    public void onCreate() {
        super.onCreate();
        eu = this;
        guarda = new Guarda(this);
        canais(this);
        fio = new HandlerThread("elo");
        fio.start();
        h = new Handler(fio.getLooper());
        registerReceiver(bateria, new IntentFilter(Intent.ACTION_BATTERY_CHANGED));
        ConnectivityManager cm = getSystemService(ConnectivityManager.class);
        rede = new ConnectivityManager.NetworkCallback() {
            @Override
            public void onAvailable(Network n) {
                h.post(() -> { if (ws == null || !ws.aberto()) { tentativa = 0; h.removeCallbacksAndMessages(null); h.post(EloService.this::conectar); } });
            }
        };
        cm.registerNetworkCallback(new NetworkRequest.Builder().addTransportType(NetworkCapabilities.TRANSPORT_WIFI).build(), rede);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && DESLIGAR.equals(intent.getAction())) {
            stopSelf();
            return START_NOT_STICKY;
        }
        Notification n = avisoFixo("Procurando o computador…");
        if (Build.VERSION.SDK_INT >= 34) startForeground(AVISO_FIXO, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
        else startForeground(AVISO_FIXO, n);
        h.removeCallbacksAndMessages(null);
        tentativa = 0;
        h.post(this::conectar);
        return START_STICKY;
    }

    @Override
    public void onDestroy() {
        eu = null;
        pareadoAgora = false;
        try { unregisterReceiver(bateria); } catch (Exception ignorado) { /* já fora */ }
        try { getSystemService(ConnectivityManager.class).unregisterNetworkCallback(rede); } catch (Exception ignorado) { /* já fora */ }
        h.removeCallbacksAndMessages(null);
        if (ws != null) ws.fechar();
        fio.quitSafely();
        mudar("Desligado");
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent i) {
        return null;
    }

    // ------------------------------------------------------------ conexão

    private void conectar() {
        if (ws != null && ws.aberto()) return;
        Protocolo.Convite c = convite;
        String host = c != null ? c.host : guarda.host();
        int porta = c != null ? c.porta : guarda.porta();
        if (host == null || (c == null && !guarda.pareado())) {
            mudar("Não pareado");
            stopSelf();
            return;
        }
        mudar(c != null ? "Pareando…" : "Procurando o computador…");
        Ws novo = new Ws();
        try {
            novo.conectar(host, porta, "/phone", new Ws.Ouvinte() {
                @Override
                public void texto(String t) { h.post(() -> recebeu(t)); }

                @Override
                public void fechou(String motivo) { h.post(() -> caiu(novo)); }
            });
            ws = novo;
            if (c != null) {
                convite = null; // o código vale uma vez
                guarda.salvarEndereco(c.host, c.porta);
                ws.enviar("{\"type\":\"hello\",\"sid\":" + Protocolo.json(c.sid) + ",\"secret\":" + Protocolo.json(c.segredo)
                        + ",\"deviceName\":" + Protocolo.json(Protocolo.corta(nomeDoAparelho(), 60)) + ",\"platform\":\"android\",\"client\":\"app\"}");
            } else {
                ws.enviar("{\"type\":\"resume\",\"deviceId\":" + Protocolo.json(guarda.id()) + ",\"token\":" + Protocolo.json(guarda.token()) + "}");
            }
        } catch (Exception e) {
            mudar("Computador não encontrado. O Elo precisa estar ligado no Excalibur.");
            agendar();
        }
    }

    private void caiu(Ws qual) {
        if (qual != ws) return;
        ws = null;
        boolean estava = pareadoAgora;
        pareadoAgora = false;
        if (!guarda.pareado()) { stopSelf(); return; }
        if (estava) tentativa = 0;
        mudar("Desconectado. Tentando de novo…");
        agendar();
    }

    private void agendar() {
        h.removeCallbacksAndMessages(null);
        h.postDelayed(this::conectar, Protocolo.espera(tentativa++));
    }

    private void recebeu(String t) {
        JSONObject m;
        try { m = new JSONObject(t); } catch (Exception e) { return; }
        switch (m.optString("type")) {
            case "paired":
                String token = m.optString("token", "");
                if (!token.isEmpty()) guarda.salvarAparelho(m.optString("deviceId"), token);
                pareadoAgora = true;
                tentativa = 0;
                mudar("Conectado ao computador");
                ultimaBateria = -1; // manda o status na hora
                Intent b = registerReceiver(null, new IntentFilter(Intent.ACTION_BATTERY_CHANGED));
                if (b != null) bateria.onReceive(this, b);
                Notificacoes.reenviarAtivas();
                break;
            case "error":
                String motivo = m.optString("reason");
                if (motivo.equals("token")) guarda.esquecer(); // desvinculado no Excalibur
                mudar(Protocolo.motivo(motivo));
                if (ws != null) ws.fechar();
                if (!guarda.pareado()) stopSelf();
                break;
            case "clipboard":
                String texto = m.optString("text", "");
                if (!texto.isEmpty()) receberArea(texto);
                break;
            case "send-sms":
                Notificacoes.responder(this, m.optString("thread"), m.optString("text"));
                break;
            default:
                break;
        }
    }

    private void mandarStatus() {
        if (!pareadoAgora || ultimaBateria < 0) return;
        enviar("{\"type\":\"status\",\"battery\":{\"level\":" + ultimaBateria + ",\"charging\":" + ultimoCarregando + "},\"link\":\"wifi\"}");
    }

    /** Texto do computador vai para a área de transferência deste celular, com um aviso (escrever é permitido em segundo plano). */
    private void receberArea(String texto) {
        ClipboardManager cb = getSystemService(ClipboardManager.class);
        cb.setPrimaryClip(ClipData.newPlainText("Excalibur", texto));
        Notification n = new Notification.Builder(this, CANAL_AVISOS)
                .setSmallIcon(R.drawable.ic_elo)
                .setContentTitle("Texto do computador copiado")
                .setContentText(Protocolo.corta(texto, 120))
                .setAutoCancel(true)
                .build();
        getSystemService(NotificationManager.class).notify(2, n);
    }

    private static String nomeDoAparelho() {
        String f = Build.MANUFACTURER == null ? "" : Build.MANUFACTURER, m = Build.MODEL == null ? "Android" : Build.MODEL;
        return m.toLowerCase().startsWith(f.toLowerCase()) ? m : (f.isEmpty() ? m : Character.toUpperCase(f.charAt(0)) + f.substring(1) + " " + m);
    }

    // ------------------------------------------------------------ avisos

    static void canais(Context c) {
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        NotificationChannel fixo = new NotificationChannel(CANAL_FIXO, "Elo ligado", NotificationManager.IMPORTANCE_LOW);
        fixo.setDescription("Aparece enquanto o Elo mantém a conexão com o computador.");
        fixo.setShowBadge(false);
        nm.createNotificationChannel(fixo);
        nm.createNotificationChannel(new NotificationChannel(CANAL_AVISOS, "Do computador", NotificationManager.IMPORTANCE_DEFAULT));
    }

    private Notification avisoFixo(String texto) {
        PendingIntent abrir = PendingIntent.getActivity(this, 0, new Intent(this, MainActivity.class), PendingIntent.FLAG_IMMUTABLE);
        PendingIntent parar = PendingIntent.getService(this, 1, new Intent(this, EloService.class).setAction(DESLIGAR), PendingIntent.FLAG_IMMUTABLE);
        return new Notification.Builder(this, CANAL_FIXO)
                .setSmallIcon(R.drawable.ic_elo)
                .setContentTitle("Elo")
                .setContentText(texto)
                .setOngoing(true)
                .setContentIntent(abrir)
                .addAction(new Notification.Action.Builder(null, "Desligar", parar).build())
                .build();
    }

    private void mudar(String texto) {
        situacao = texto;
        if (eu == this) getSystemService(NotificationManager.class).notify(AVISO_FIXO, avisoFixo(texto));
        Runnable r = aoMudar;
        if (r != null) r.run();
    }
}
