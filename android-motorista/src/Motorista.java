package br.com.interligacoop.motorista;

import android.Manifest;
import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.os.Bundle;
import android.os.Build;
import android.text.InputType;
import android.view.inputmethod.InputMethodManager;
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
        estado=new TextView(this);estado.setTextSize(15);estado.setPadding(0,spacing/2,0,spacing/2);
        estado.setText("Homologação de GPS real. Use somente durante o turno autorizado.");box.addView(estado);
        host=new EditText(this);host.setHint("Endereço do servidor");host.setText("https://interliga-coop-piloto-gps.interliga2026a.workers.dev");
        host.setVisibility(android.view.View.GONE);box.addView(host);
        // O endereço do Worker é um detalhe técnico sem utilidade para o
        // motorista no uso normal (sempre o mesmo, já preenchido) — fica
        // escondido atrás deste link discreto, só para suporte/depuração.
        TextView avancado=new TextView(this);avancado.setText("Configurações avançadas");
        avancado.setTextColor(Color.rgb(90,100,120));avancado.setTextSize(12);
        avancado.setPadding(0,0,0,spacing/2);
        avancado.setOnClickListener(v->host.setVisibility(host.getVisibility()==android.view.View.GONE?android.view.View.VISIBLE:android.view.View.GONE));
        box.addView(avancado);
        user=new EditText(this);user.setHint("Usuário individual");user.setSingleLine();box.addView(user);
        senha=new EditText(this);senha.setHint("Senha");senha.setInputType(InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_VARIATION_PASSWORD);box.addView(senha);
        iniciar=new Button(this);iniciar.setText("Iniciar transmissão GPS");box.addView(iniciar);iniciar.setOnClickListener(v->permissao());
        Button parar=new Button(this);parar.setText("Parar transmissão");box.addView(parar);parar.setOnClickListener(v->{
            stopService(new Intent(this,Rastreador.class));mostrar("Transmissão solicitada para parar.",false);
        });
        TextView cuidado=new TextView(this);cuidado.setText("Ocorrências · use os botões somente quando estiver parado em segurança.");box.addView(cuidado);
        EditText nota=new EditText(this);nota.setHint("Observação complementar (opcional)");
        nota.setFilters(new android.text.InputFilter[]{new android.text.InputFilter.LengthFilter(240)});box.addView(nota);
        String[][] acoes={{"Carro quebrou","quebra"},{"Congestionamento","congestionamento"},
            {"Acidente na via","acidente"},{"Outra ocorrência","outra"},
            {"Informar normalização da ocorrência","normalizar"},{"Confirmar congestionamento do trecho","confirmar"}};
        for(String[] acao:acoes){
            Button b=new Button(this);b.setText(acao[0]);b.setMinHeight((int)(51*getResources().getDisplayMetrics().density));box.addView(b);
            b.setOnClickListener(v->new android.app.AlertDialog.Builder(this).setTitle(acao[0])
                .setMessage("Confirme apenas se estiver parado em segurança.")
                .setNegativeButton("Cancelar",null).setPositiveButton("Confirmar",(dlg,w)->{
                    if(Rastreador.registrar(acao[1],nota.getText().toString(),msg->runOnUiThread(()->mostrar(msg,false)))){
                        nota.setText("");
                    }else mostrar("Inicie a transmissão no seu turno antes de informar uma ocorrência.",true);
                }).show());
        }
    }
    // O relato "a senha é apagada e o app não avança nem mostra erro" batia
    // com o teclado virtual cobrindo a mensagem de estado (que fica ACIMA
    // dos campos, pode sair da tela quando o teclado abre). Agora toda
    // atualização de estado também fecha o teclado, rola para o topo e
    // mostra um Toast — impossível de não perceber mesmo com o teclado
    // aberto, independente da causa real da falha.
    private void mostrar(String texto, boolean erro){
        estado.setText(texto);
        estado.setTextColor(erro?Color.rgb(176,32,32):Color.rgb(14,96,48));
        Object imm=getSystemService(Context.INPUT_METHOD_SERVICE);
        if(imm instanceof InputMethodManager && getCurrentFocus()!=null)
            ((InputMethodManager)imm).hideSoftInputFromWindow(getCurrentFocus().getWindowToken(),0);
        estado.post(()->((ScrollView)estado.getParent().getParent()).smoothScrollTo(0,0));
        Toast.makeText(this,texto,Toast.LENGTH_LONG).show();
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
        else mostrar("Autorize a localização precisa e notificações para iniciar.",true);
    }
    private void autenticar(){
        final String endpoint;
        try{endpoint=Api.validar(host.getText().toString());}catch(Exception e){mostrar(e.getMessage(),true);return;}
        String nome=user.getText().toString().trim(), chave=senha.getText().toString();senha.setText("");
        if(nome.isEmpty()){mostrar("Informe o usuário.",true);return;}
        if(chave.isEmpty()){mostrar("Informe a senha.",true);return;}
        iniciar.setEnabled(false);
        mostrar("Autenticando com "+endpoint+" …",false);
        new Thread(()->{
            try{
                JSONObject login=Api.call(endpoint,"/login",null,new JSONObject().put("name",nome).put("password",chave));
                String token=login.getString("token");
                JSONObject turno=Api.call(endpoint,"/turno",token,null);
                if(turno==null)throw new Exception("Login OK, mas nenhum turno foi autorizado agora para este usuário. Peça ao proprietário para autorizar o turno.");
                runOnUiThread(()->{
                    try{
                        if(isFinishing())throw new IllegalStateException("Volte à tela do aplicativo para iniciar.");
                        Intent i=new Intent(this,Rastreador.class);
                        i.putExtra("base",endpoint).putExtra("token",token).putExtra("turno",turno.toString()).putExtra("exp",login.optLong("exp"));
                        i.putExtra("user",nome);
                        startForegroundService(i);
                        mostrar("Coleta iniciada para o veículo "+turno.optString("vehicle","")+". A notificação mostra o estado do GPS.",false);
                    }catch(Exception e){mostrar(String.valueOf(e.getMessage()),true);}
                    finally{iniciar.setEnabled(true);}
                });
            }catch(Api.Reject e){
                String motivo = e.status==401 ? "Usuário ou senha incorretos."
                    : e.status==429 ? "Muitas tentativas em pouco tempo — aguarde um minuto e tente de novo."
                    : e.getMessage();
                runOnUiThread(()->{mostrar("Não foi possível iniciar: "+motivo,true);iniciar.setEnabled(true);});
            }catch(Exception e){
                String motivo = e.getClass().getSimpleName()+(e.getMessage()!=null?(": "+e.getMessage()):"")
                    +" — confira a conexão de internet do celular.";
                runOnUiThread(()->{mostrar("Não foi possível iniciar: "+motivo,true);iniciar.setEnabled(true);});
            }
        },"coop-login").start();
    }
}
