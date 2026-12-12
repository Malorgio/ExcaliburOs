package org.excalibur.elo;

import android.app.Notification;
import android.app.PendingIntent;
import android.app.RemoteInput;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Parcelable;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;

import java.util.HashMap;
import java.util.Map;

/**
 * Lê as notificações que o usuário autorizou (Ajustes › Acesso a notificações) e manda ao Excalibur (decisão #212):
 * conversas (estilo de mensagem: WhatsApp, Telegram, SMS…) viram `message`, uma por mensagem; o resto vira
 * `notification`. Responder do computador usa o próprio botão "Responder" da notificação (RemoteInput), como um
 * relógio faz: não precisa de permissão de SMS nem de conta em serviço nenhum. Ficam de fora os avisos fixos
 * (música tocando, downloads, o próprio Elo) e os resumos de grupo.
 */
public final class Notificacoes extends NotificationListenerService {
    private static volatile Notificacoes eu;
    /** conversa (id curto) → chave da notificação que tem o botão Responder */
    private static final Map<String, String> CONVERSAS = new HashMap<>();

    @Override
    public void onListenerConnected() {
        eu = this;
        reenviarAtivas();
    }

    @Override
    public void onListenerDisconnected() {
        eu = null;
    }

    @Override
    public void onNotificationPosted(StatusBarNotification sbn) {
        if (EloService.conectado()) mandar(sbn);
    }

    /** Ao conectar, manda o que já está na gaveta de notificações (o Excalibur guarda as 50 mais recentes). */
    static void reenviarAtivas() {
        Notificacoes n = eu;
        if (n == null || !EloService.conectado()) return;
        try {
            for (StatusBarNotification sbn : n.getActiveNotifications()) n.mandar(sbn);
        } catch (Exception ignorado) {
            // serviço ainda não conectado ao sistema
        }
    }

    private void mandar(StatusBarNotification sbn) {
        Notification n = sbn.getNotification();
        if (sbn.getPackageName().equals(getPackageName())) return;
        if ((n.flags & (Notification.FLAG_ONGOING_EVENT | Notification.FLAG_FOREGROUND_SERVICE | Notification.FLAG_GROUP_SUMMARY)) != 0) return;
        Bundle x = n.extras;
        String app = nomeDoApp(sbn.getPackageName());
        CharSequence titulo = x.getCharSequence(Notification.EXTRA_CONVERSATION_TITLE);
        if (titulo == null) titulo = x.getCharSequence(Notification.EXTRA_TITLE);
        Parcelable[] msgs = x.getParcelableArray(Notification.EXTRA_MESSAGES);
        if (msgs != null && msgs.length > 0) {
            String conversa = Protocolo.idCurto(sbn.getKey());
            synchronized (CONVERSAS) { CONVERSAS.put(conversa, sbn.getKey()); }
            String nome = Protocolo.corta(titulo == null ? app : titulo, 80);
            int ini = Math.max(0, msgs.length - 10); // as últimas 10 de cada conversa bastam
            for (int i = ini; i < msgs.length; i++) {
                if (!(msgs[i] instanceof Bundle)) continue;
                Bundle b = (Bundle) msgs[i];
                CharSequence texto = b.getCharSequence("text");
                if (texto == null) continue;
                long ts = b.getLong("time", sbn.getPostTime());
                CharSequence de = b.getCharSequence("sender");
                if (de == null && Build.VERSION.SDK_INT >= 28) {
                    android.app.Person p = b.getParcelable("sender_person");
                    if (p != null) de = p.getName();
                }
                boolean minha = de == null; // no estilo de mensagem, a do próprio usuário vem sem remetente
                EloService.enviar("{\"type\":\"message\",\"id\":" + Protocolo.json(conversa + "-" + ts + "-" + i)
                        + ",\"thread\":" + Protocolo.json(conversa) + ",\"name\":" + Protocolo.json(app.equals(nome) ? nome : nome + " · " + app)
                        + ",\"from\":" + Protocolo.json(Protocolo.corta(de == null ? "" : de, 40))
                        + ",\"text\":" + Protocolo.json(Protocolo.corta(texto, 4000)) + ",\"ts\":" + ts
                        + ",\"direction\":" + (minha ? "\"out\"" : "\"in\"") + "}");
            }
            return;
        }
        CharSequence corpo = x.getCharSequence(Notification.EXTRA_BIG_TEXT);
        if (corpo == null) corpo = x.getCharSequence(Notification.EXTRA_TEXT);
        if (titulo == null && corpo == null) return;
        EloService.enviar("{\"type\":\"notification\",\"id\":" + Protocolo.json(Protocolo.idCurto(sbn.getKey() + "|" + sbn.getPostTime()))
                + ",\"app\":" + Protocolo.json(Protocolo.corta(app, 60)) + ",\"title\":" + Protocolo.json(Protocolo.corta(titulo, 200))
                + ",\"body\":" + Protocolo.json(Protocolo.corta(corpo, 200)) + ",\"ts\":" + sbn.getPostTime() + "}");
    }

    private String nomeDoApp(String pacote) {
        try {
            PackageManager pm = getPackageManager();
            ApplicationInfo ai = pm.getApplicationInfo(pacote, 0);
            return pm.getApplicationLabel(ai).toString();
        } catch (Exception e) {
            return pacote;
        }
    }

    /** Responde pela notificação da conversa. Se não der, avisa o Excalibur com uma notificação do próprio Elo. */
    static void responder(Context c, String conversa, String texto) {
        String erro = tentarResponder(conversa, texto);
        if (erro != null) {
            EloService.enviar("{\"type\":\"notification\",\"id\":" + Protocolo.json("elo-" + System.currentTimeMillis())
                    + ",\"app\":\"Elo\",\"title\":\"A resposta não foi enviada\",\"body\":" + Protocolo.json(erro)
                    + ",\"ts\":" + System.currentTimeMillis() + "}");
        }
    }

    private static String tentarResponder(String conversa, String texto) {
        Notificacoes n = eu;
        if (n == null) return "O acesso às notificações está desligado no celular.";
        String chave;
        synchronized (CONVERSAS) { chave = CONVERSAS.get(conversa); }
        if (chave == null) return "Esta conversa não está mais nas notificações do celular.";
        StatusBarNotification[] ativas;
        try { ativas = n.getActiveNotifications(new String[] {chave}); } catch (Exception e) { ativas = null; }
        if (ativas == null || ativas.length == 0) return "A notificação desta conversa já foi dispensada no celular.";
        Notification.Action[] acoes = ativas[0].getNotification().actions;
        if (acoes != null) {
            for (Notification.Action a : acoes) {
                RemoteInput[] ri = a.getRemoteInputs();
                if (ri == null || ri.length == 0 || !ri[0].getAllowFreeFormInput()) continue;
                Intent i = new Intent();
                Bundle b = new Bundle();
                for (RemoteInput r : ri) b.putCharSequence(r.getResultKey(), texto);
                RemoteInput.addResultsToIntent(ri, i, b);
                try {
                    a.actionIntent.send(n, 0, i);
                    return null;
                } catch (PendingIntent.CanceledException e) {
                    return "O app da conversa não aceitou a resposta.";
                }
            }
        }
        return "Este app não deixa responder pela notificação.";
    }
}
