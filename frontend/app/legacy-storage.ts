/* Migração das preferências locais da marca antiga (FE-06). Até 2026-11-09 toda chave do localStorage começava
   com "concord-"; agora começa com "dispeak-". O script abaixo roda inline no <head> (app/layout.tsx), antes de
   qualquer JS do cliente ler uma preferência: copia cada "concord-*" para o "dispeak-*" correspondente (sem
   sobrescrever um valor novo que já exista) e apaga a antiga. Idempotente: sem chave antiga, não faz nada.
   É uma string (e não uma função) para haver uma fonte só: o layout injeta este texto e o teste executa o mesmo
   texto contra um storage falso. Armazenamento bloqueado (modo privado, política do navegador) é ignorado. */
export const LEGACY_STORAGE_PREFIX = "concord-";
export const STORAGE_PREFIX = "dispeak-";

export const LEGACY_STORAGE_MIGRATION_SCRIPT =
  `try{var s=window.localStorage,o=${JSON.stringify(LEGACY_STORAGE_PREFIX)},n=${JSON.stringify(STORAGE_PREFIX)},k=[];` +
  `for(var i=0;i<s.length;i++){var x=s.key(i);if(x&&x.indexOf(o)===0)k.push(x)}` +
  `for(var j=0;j<k.length;j++){var d=n+k[j].slice(o.length);if(s.getItem(d)===null)s.setItem(d,s.getItem(k[j]));s.removeItem(k[j])}` +
  `}catch(e){/* armazenamento indisponível: as preferências voltam ao padrão */}`;
