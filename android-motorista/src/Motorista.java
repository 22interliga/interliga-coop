package br.com.interligacoop.motorista;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.os.Bundle;
import android.os.Build;
import android.text.InputType;
import android.widget.*;
import org.json.JSONObject;

public final class Motorista extends Activity {
    private TextView estado;
    private EditText host, user, senha;
    private Button iniciar;

    @Override public void onCreate(Bundle saved) {
        super.onCreate(saved);
        int spacing=(int)(20*getResources().getDisplayMetrics().density);
        ScrollView scroll=new ScrollView(this);
        LinearLayout box=new LinearLayout(this);box.setOrientation(LinearLayout.VERTICAL);
        box.setPadding(spacing,spacing*2,spacing,spacing);scroll.addView(box);setContentView(scroll);
        TextView marca=new TextView(this);marca.setText("Interliga Coop Motorista");marca.setTextSize(26);marca.setTextColor(Color.rgb(14,48,96));box.addView(marca);
        estado=new TextView(this);estado.setText("Homologação de GPS real. Use somente durante o turno autorizado.");box.addView(estado);
        host=new EditText(this);host.setHint("Endereço do servidor");host.setText("https://interliga-coop-piloto-gps.interliga2026a.workers.dev");box.addView(host);
        user=new EditText(this);user.setHint("Usuário individual");user.setSingleLine();box.addView(user);
        senha=new EditText(this);senha.setHint("Senha");senha.setInputType(InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_VARIATION_PASSWORD);box.addView(senha);
        iniciar=new Button(this);iniciar.setText("Iniciar transmissão GPS");box.addView(iniciar);iniciar.setOnClickListener(v->permissao());
        Button parar=new Button(this);parar.setText("Parar transmissão");box.addView(parar);parar.setOnClickListener(v->{
            stopService(new Intent(this,Rastreador.class));estado.setText("Transmissão solicitada para parar.");
        });
    }
    private void permissao(){
        if(checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION)!=PackageManager.PERMISSION_GRANTED){
            requestPermissions(new String[]{Manifest.permission.ACCESS_FINE_LOCATION,Manifest.permission.ACCESS_COARSE_LOCATION},41);return;
        }
        if(Build.VERSION.SDK_INT>=33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)!=PackageManager.PERMISSION_GRANTED){
            requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS},42);return;
        }
        autenticar();
    }
    @Override public void onRequestPermissionsResult(int request,String[] permissions,int[] result){
        super.onRequestPermissionsResult(request,permissions,result);
        if(result.length>0 && result[0]==PackageManager.PERMISSION_GRANTED) permissao();
        else estado.setText("Autorize a localização precisa e notificações para iniciar.");
    }
    private void autenticar(){
        final String endpoint;
        try{endpoint=Api.validar(host.getText().toString());}catch(Exception e){estado.setText(e.getMessage());return;}
        String nome=user.getText().toString().trim(), chave=senha.getText().toString();senha.setText("");
        iniciar.setEnabled(false);
        new Thread(()->{
            try{
                JSONObject login=Api.call(endpoint,"/login",null,new JSONObject().put("name",nome).put("password",chave));
                String token=login.getString("token");
                JSONObject turno=Api.call(endpoint,"/turno",token,null);
                if(turno==null)throw new Exception("Nenhum turno foi autorizado neste horário.");
                runOnUiThread(()->{
                    try{
                        if(isFinishing()||!hasWindowFocus())throw new IllegalStateException("Volte à tela do aplicativo para iniciar.");
                        Intent i=new Intent(this,Rastreador.class);
                        i.putExtra("base",endpoint).putExtra("token",token).putExtra("turno",turno.toString()).putExtra("exp",login.optLong("exp"));
                        startForegroundService(i);
                        estado.setText("Coleta iniciada. A notificação mostra o estado do GPS.");
                    }catch(Exception e){estado.setText(e.getMessage());}
                    finally{iniciar.setEnabled(true);}
                });
            }catch(Exception e){runOnUiThread(()->{estado.setText("Não foi possível iniciar: "+e.getMessage());iniciar.setEnabled(true);});}
        },"coop-login").start();
    }
}
