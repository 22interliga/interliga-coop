import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';

const window={};
vm.runInNewContext(readFileSync(new URL('../mapa.js',import.meta.url),'utf8'),{window});

test('mapa: 30 prefixos no mesmo terminal ficam separados em tamanhos de tela diferentes',()=>{
  for(const [largura,altura] of [[320,350],[768,420],[1280,460],[1920,780]]){
    const terminal={x:largura/2,y:altura-38};
    const points=Array.from({length:30},(_,i)=>({...terminal,prefixo:String(i+1).padStart(3,'0')}));
    const layout=window.Mapa.distribuir(points,largura,altura,[terminal]);
    assert.equal(layout.length,30);
    for(let i=0;i<layout.length;i++){
      const a=layout[i];
      assert.ok(a.x>=a.w/2&&a.x<=largura-a.w/2&&a.y>=a.h/2&&a.y<=altura-a.h/2);
      assert.equal(points[i].x,terminal.x);
      for(const b of layout.slice(0,i))
        assert.ok(Math.abs(a.x-b.x)>=(a.w+b.w)/2||Math.abs(a.y-b.y)>=(a.h+b.h)/2);
    }
  }
});
