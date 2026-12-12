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
import java.nio.charset.StandardCharsets;
import java.util.function.Consumer;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import org.json.JSONArray;
import org.json.JSONObject;

public final class Rastreador extends Service {
    private static final String CANAL="coop-gps";
    private static volatile Rastreador ativo;
    private final ScheduledExecutorService executor=Executors.newSingleThreadScheduledExecutor();
    private LocationManager gps;
    private JSONArray pendentes=new JSONArray();
    private JSONArray eventos=new JSONArray();
    private String filaOcorrencias, ultimaOcorrencia="", congestionamento="";
    private final java.util.Set<String> alertados=new java.util.HashSet<>();
    private long proximaConsultaOcorrencia;
    private Location posicaoRecente;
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
    static boolean registrar(String acao,String nota,Consumer<String> retorno){
        Rastreador servico=ativo;
        if(servico==null)return false;
        try{servico.executor.execute(()->servico.enfileirarOcorrencia(acao,nota,retorno));return true;}
        catch(java.util.concurrent.RejectedExecutionException e){return false;}
    }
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
            filaOcorrencias="ocorrencias-"+UUID.nameUUIDFromBytes((base+"|"+intent.getStringExtra("user")).getBytes(StandardCharsets.UTF_8));
            var ops=getSharedPreferences(filaOcorrencias,MODE_PRIVATE);
            eventos=new JSONArray(ops.getString("eventos","[]"));
            ultimaOcorrencia=ops.getString("ultima","");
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
            ativo=this;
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
        posicaoRecente=pos;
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
    private void salvarEventos(){
        getSharedPreferences(filaOcorrencias,MODE_PRIVATE).edit().putString("eventos",eventos.toString())
            .putString("ultima",ultimaOcorrencia).commit();
    }
    private void enfileirarOcorrencia(String acao,String nota,Consumer<String> retorno){
        if(expirou()){retorno.accept("O turno expirou.");return;}
        if(eventos.length()>=30){retorno.accept("Fila de ocorrências cheia. Aguarde conexão.");return;}
        try{
            long agora=System.currentTimeMillis();
            String key=UUID.randomUUID().toString();
            JSONObject payload=new JSONObject().put("captured",agora).put("note",nota.trim());
            String rota="/ocorrencias";
            if(acao.equals("normalizar")){
                if(ultimaOcorrencia.isEmpty()){retorno.accept("Nenhuma ocorrência sua disponível para normalização.");return;}
                rota+="/normalizar";payload.put("id",ultimaOcorrencia).put("key",key);
            }else if(acao.equals("confirmar")){
                if(congestionamento.isEmpty()){retorno.accept("Nenhum alerta de congestionamento neste trecho.");return;}
                rota+="/confirmar";payload.put("id",congestionamento);
            }else{
                payload.put("id",key).put("shift",turno).put("kind",acao);
                Location p=posicaoRecente;
                if(p!=null&&Math.abs(agora-p.getTime())<=90000)
                    payload.put("lat",p.getLatitude()).put("lon",p.getLongitude()).put("accuracy",p.getAccuracy());
                ultimaOcorrencia=key;
            }
            eventos.put(new JSONObject().put("path",rota).put("payload",payload));
            salvarEventos();
            retorno.accept("Ocorrência guardada. A transmissão será confirmada pelo servidor.");
            sincronizar();
        }catch(Exception e){retorno.accept("Não foi possível guardar a ocorrência.");}
    }
    private void sincronizarOcorrencias() throws Exception {
        for(int i=0;i<4&&eventos.length()>0;i++){
            JSONObject item=eventos.getJSONObject(0);
            try{
                Api.call(base,item.getString("path"),token,item.getJSONObject("payload"));
                if(item.getString("path").endsWith("/normalizar")&&ultimaOcorrencia.equals(item.getJSONObject("payload").optString("id")))
                    ultimaOcorrencia="";
            }
            catch(Api.Reject e){
                if(e.status!=400&&e.status!=403&&e.status!=409)throw e;
                notificar("Uma ocorrência foi recusada. Confira o turno com a Operação.");
            }
            eventos.remove(0);salvarEventos();
        }
    }
    private void consultarAlertas(long agora){
        if(agora<proximaConsultaOcorrencia)return;
        proximaConsultaOcorrencia=agora+60000;
        try{
            JSONArray lista=Api.list(base,"/ocorrencias",token);
            congestionamento="";
            for(int i=0;i<lista.length();i++){
                JSONObject item=lista.getJSONObject(i);
                if(!item.optBoolean("compartilhada")||item.optBoolean("confirmed"))continue;
                String id=item.getString("id");
                if(congestionamento.isEmpty())congestionamento=id;
                if(alertados.add(id)){
                    Notification aviso=new Notification.Builder(this,CANAL).setSmallIcon(android.R.drawable.ic_dialog_info)
                        .setContentTitle("Congestionamento neste trecho")
                        .setContentText("Confira somente quando estiver parado em segurança.").setAutoCancel(true).build();
                    getSystemService(NotificationManager.class).notify(5,aviso);
                }
            }
        }catch(Exception ignored){}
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
            sincronizarOcorrencias();
            while(!expirou() && pendentes.length()>0 && enviados<10){
                Api.call(base,"/gps",token,pendentes.getJSONObject(0));
                pendentes.remove(0);salvar();enviados++;
            }
            falhas=0;
            consultarAlertas(SystemClock.elapsedRealtime());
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
        if(ativo==this)ativo=null;
        if(gps!=null)gps.removeUpdates(listener);
        executor.shutdownNow();
        stopForeground(STOP_FOREGROUND_REMOVE);
        super.onDestroy();
    }
}
