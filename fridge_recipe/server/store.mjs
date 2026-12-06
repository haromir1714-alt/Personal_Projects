import {DatabaseSync} from 'node:sqlite';
import {randomUUID,createHash} from 'node:crypto';
import {profileName,identifier,recipe,backup} from '../public/model.js';

export class StoreError extends Error{constructor(message,status=400){super(message);this.status=status;}}
export function createStore(file=':memory:'){
  const db=new DatabaseSync(file);
  db.exec(`PRAGMA foreign_keys=ON;
    CREATE TABLE IF NOT EXISTS profiles(id TEXT PRIMARY KEY,name TEXT NOT NULL UNIQUE,created_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS recipes(id TEXT PRIMARY KEY,profile_id TEXT NOT NULL REFERENCES profiles(id),fingerprint TEXT NOT NULL,body TEXT NOT NULL,created_at TEXT NOT NULL,cooked_count INTEGER NOT NULL DEFAULT 0 CHECK(cooked_count>=0 AND cooked_count<=10000),UNIQUE(profile_id,fingerprint));`);
  function requireProfile(id){identifier(id);const row=db.prepare('SELECT id,name,created_at AS createdAt FROM profiles WHERE id=?').get(id);if(!row)throw new StoreError('선택한 로컬 프로필을 찾지 못했습니다.',404);return {...row};}
  function list(id){requireProfile(id);return db.prepare('SELECT id,body,created_at AS createdAt,cooked_count AS cookedCount FROM recipes WHERE profile_id=? ORDER BY created_at DESC,id').all(id).map(row=>({id:row.id,recipe:recipe(JSON.parse(row.body)),createdAt:row.createdAt,cookedCount:row.cookedCount}));}
  function save(id,value,cookedCount=0){
    requireProfile(id);const normalized=recipe(value),body=JSON.stringify(normalized),fingerprint=createHash('sha256').update(body).digest('hex');
    const existing=db.prepare('SELECT id,cooked_count AS cookedCount FROM recipes WHERE profile_id=? AND fingerprint=?').get(id,fingerprint);
    if(existing)return {id:existing.id,duplicate:true};
    if(db.prepare('SELECT count(*) AS n FROM recipes WHERE profile_id=?').get(id).n>=500)throw new StoreError('프로필마다 최대 500개를 저장할 수 있습니다.');
    if(db.prepare('SELECT COALESCE(SUM(length(CAST(body AS BLOB))),0) AS n FROM recipes WHERE profile_id=?').get(id).n+Buffer.byteLength(body)>6*1024*1024)throw new StoreError('프로필 저장 용량 6MB를 초과했습니다. 먼저 백업하고 오래된 레시피를 정리해 주세요.');
    const recipeId=randomUUID();db.prepare('INSERT INTO recipes(id,profile_id,fingerprint,body,created_at,cooked_count) VALUES(?,?,?,?,?,?)').run(recipeId,id,fingerprint,body,new Date().toISOString(),cookedCount);
    return {id:recipeId,duplicate:false};
  }
  return {
    profiles(){return db.prepare('SELECT id,name,created_at AS createdAt FROM profiles ORDER BY created_at,id').all().map(row=>({...row}));},
    createProfile(name){const normalized=profileName(name);if(db.prepare('SELECT id FROM profiles WHERE name=?').get(normalized))throw new StoreError('같은 이름의 프로필이 있습니다.');if(db.prepare('SELECT count(*) AS n FROM profiles').get().n>=20)throw new StoreError('로컬 프로필은 최대 20개입니다.');const id=randomUUID();db.prepare('INSERT INTO profiles VALUES(?,?,?)').run(id,normalized,new Date().toISOString());return requireProfile(id);},
    list,save,
    remove(profileId,id){requireProfile(profileId);identifier(id);if(!db.prepare('DELETE FROM recipes WHERE profile_id=? AND id=?').run(profileId,id).changes)throw new StoreError('저장한 레시피를 찾지 못했습니다.',404);},
    cook(profileId,id,delta){requireProfile(profileId);identifier(id);if(![1,-1].includes(delta))throw new StoreError('요리 횟수는 한 번씩 변경할 수 있습니다.');const result=db.prepare('UPDATE recipes SET cooked_count=cooked_count+? WHERE profile_id=? AND id=? AND cooked_count+? BETWEEN 0 AND 10000').run(delta,profileId,id,delta);if(!result.changes)throw new StoreError('레시피가 없거나 요리 횟수 범위를 벗어났습니다.');},
    stats(id){const records=list(id),counts=new Map();for(const record of records)for(const item of record.recipe.ingredients)counts.set(item.name,(counts.get(item.name)??0)+1);return {saved:records.length,cooked:records.reduce((sum,item)=>sum+item.cookedCount,0),frequent:[...counts].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0],'ko')).slice(0,5).map(([name,count])=>({name,count}))};},
    export(id){const profile=requireProfile(id);return backup({version:1,profileName:profile.name,recipes:list(id).map(item=>({recipe:item.recipe,cookedCount:item.cookedCount}))});},
    import(id,input){requireProfile(id);const data=backup(input);let added=0;db.exec('BEGIN');try{for(const item of data.recipes){const result=save(id,item.recipe,item.cookedCount);if(result.duplicate)db.prepare('UPDATE recipes SET cooked_count=MAX(cooked_count,?) WHERE profile_id=? AND id=?').run(item.cookedCount,id,result.id);else added++;}db.exec('COMMIT');return {added,total:list(id).length};}catch(error){db.exec('ROLLBACK');throw error;}},
    close(){db.close();}
  };
}
