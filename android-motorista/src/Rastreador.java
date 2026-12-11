package br.com.interligacoop.motorista;

import android.app.*;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.IBinder;
import android.os.Looper;
import android.os.SystemClock;
import java.util.UUID;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import org.json.JSONArray;
import org.json.JSONObject;

public final class Rastreador extends Service {
    private static final String CANAL="coop-gps";
    private final ScheduledExecutorService executor=Executors.newSingleThreadScheduledExecutor();
    private LocationManager gps;
    private JSONArray pendentes=new JSONArray();
    private String base,token,turno,prefixo;
    private long inicio,fim,limiteMonotono,ultimoEnvio,ultimoGps;
    private long proximaTentativa;
    private long ultimaAutorizacao, proximaVerificacao;
    private Location pontoControle;
    private int falhas;
    private Location ultima;
    private boolean iniciado;

    private final LocationListener listener=pos->{
        if (pos.isMock() || !pos.hasAccuracy()) return;
        executor.execute(()->onGps(pos));
    };
    @Override public IBinder onBind(Intent intent){return null;}
    @Override public int onStartCommand(Intent intent,int flags,int startId){
        if(iniciado)return START_NOT_STICKY;
        if(intent==null){stopSelf();return START_NOT_STICKY;}
        getSystemService(NotificationManager.class).createNotificationChannel(
            new NotificationChannel(CANAL,"Transmissão GPS do turno",NotificationManager.IMPORTANCE_LOW));
        startForeground(4,notificacao("Aguardando posição do GPS"),ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION);
        try{
            JSONObject info=new JSONObject(intent.getStringExtra("turno"));
            base=Api.validar(intent.getStringExtra("base"));token=intent.getStringExtra("token");
            turno=info.getString("id");prefixo=info.getString("vehicle");inicio=info.getLong("start");fim=info.getLong("end");
            if(!info.isNull("nearLat")&&!info.isNull("nearLon")){
                pontoControle=new Location("controle");
                pontoControle.setLatitude(info.getDouble("nearLat"));
                pontoControle.setLongitude(info.getDouble("nearLon"));
            }
            long limite=Math.min(fim,intent.getLongExtra("exp",0));
            if(limite<=System.currentTimeMillis())throw new IllegalStateException("Turno vencido");
            limiteMonotono=SystemClock.elapsedRealtime()+limite-System.currentTimeMillis();
            ultimaAutorizacao=SystemClock.elapsedRealtime();
            var prefs=getSharedPreferences("offline",MODE_PRIVATE);
            if(turno.equals(prefs.getString("turno","")))
                pendentes=new JSONArray(prefs.getString("amostras","[]"));
            else prefs.edit().clear().apply();
            gps=getSystemService(LocationManager.class);
            gps.requestLocationUpdates(LocationManager.GPS_PROVIDER,5000,0,listener,Looper.getMainLooper());
            iniciado=true;
            executor.scheduleWithFixedDelay(this::sincronizar,0,5,TimeUnit.SECONDS);
        }catch(Exception e){stopSelf();}
        return START_NOT_STICKY;
    }
    private boolean expirou(){
        return System.currentTimeMillis()>=fim || SystemClock.elapsedRealtime()>=limiteMonotono;
    }
    private void onGps(Location pos){
        if(expirou()){stopSelf();return;}
        if(pos.getTime()<inicio||pos.getTime()>=fim||System.currentTimeMillis()-pos.getTime()>30000)return;
        long instante=SystemClock.elapsedRealtime();
        if(instante-ultimaAutorizacao>=120000)return;
        boolean movendo=pos.hasSpeed()&&pos.getSpeed()>=1.5f;
        boolean perto=pontoControle!=null&&pos.getAccuracy()<=50&&pos.distanceTo(pontoControle)<=150;
        long intervalo=(ultima==null||perto)?5000:(movendo?15000:45000);
        ultimoGps=instante;
        if(ultima!=null&&instante-ultimoEnvio<intervalo)return;
        try{
            JSONObject item=new JSONObject().put("id",UUID.randomUUID().toString()).put("shift",turno)
                .put("captured",pos.getTime()).put("lat",pos.getLatitude()).put("lon",pos.getLongitude()).put("accuracy",pos.getAccuracy());
            if(pos.hasSpeed()&&pos.getSpeed()<=100)item.put("speed",pos.getSpeed());
            if(pendentes.length()>=1000)pendentes.remove(0);
            pendentes.put(item);
            ultima=pos;ultimoEnvio=instante;salvar();
            sincronizar();
        }catch(Exception ignored){}
    }
    private void salvar(){
        getSharedPreferences("offline",MODE_PRIVATE).edit().putString("turno",turno).putString("amostras",pendentes.toString()).apply();
    }
    private void sincronizar(){
        if(expirou()){
            getSharedPreferences("offline",MODE_PRIVATE).edit().clear().apply();
            stopSelf();return;
        }
        long agora=SystemClock.elapsedRealtime();
        if(agora<proximaTentativa)return;
        try{
            if(agora>=proximaVerificacao){
                JSONObject ativo=Api.call(base,"/turno/status?id="+turno,token,null);
                if(!ativo.optBoolean("active")){
                    getSharedPreferences("offline",MODE_PRIVATE).edit().clear().apply();
                    stopSelf();return;
                }
                ultimaAutorizacao=SystemClock.elapsedRealtime();
                proximaVerificacao=ultimaAutorizacao+60000;
            }
            int enviados=0;
            while(!expirou() && pendentes.length()>0 && enviados<10){
                Api.call(base,"/gps",token,pendentes.getJSONObject(0));
                pendentes.remove(0);salvar();enviados++;
            }
            falhas=0;
            String estado=ultimoGps==0||agora-ultimoGps>60000?"Aguardando sinal GPS":"GPS atualizado";
            notificar(estado+(pendentes.length()>0?" · "+pendentes.length()+" na fila":""));
        }catch(Api.Reject e){
            if(e.status==401 || e.status==403 || e.status==404){
                getSharedPreferences("offline",MODE_PRIVATE).edit().clear().apply();
                stopSelf();return;
            }
            if(e.status==400 && pendentes.length()>0){pendentes.remove(0);salvar();return;}
            reagendar(agora);
        }catch(Exception e){reagendar(agora);}
    }
    private void reagendar(long agora){
        proximaTentativa=agora+Math.min(60000,5000L<<Math.min(falhas++,4));
        String estado=agora-ultimaAutorizacao>=120000?"Coleta suspensa até confirmar o turno":"Aguardando conexão";
        notificar(estado+" · "+pendentes.length()+" posição(ões) na fila");
    }
    private void notificar(String texto){
        getSystemService(NotificationManager.class).notify(4,notificacao(texto));
    }
    private Notification notificacao(String texto){
        PendingIntent abrir=PendingIntent.getActivity(this,0,new Intent(this,Motorista.class),PendingIntent.FLAG_IMMUTABLE);
        return new Notification.Builder(this,CANAL).setSmallIcon(android.R.drawable.ic_menu_mylocation)
            .setContentTitle("Interliga Coop · GPS"+(prefixo==null?"":" · "+prefixo)).setContentText(texto)
            .setContentIntent(abrir).setOngoing(true).setOnlyAlertOnce(true).build();
    }
    @Override public void onDestroy(){
        if(gps!=null)gps.removeUpdates(listener);
        executor.shutdownNow();
        stopForeground(STOP_FOREGROUND_REMOVE);
        super.onDestroy();
    }
}
