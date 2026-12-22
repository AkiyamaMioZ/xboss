import {demo} from './fixtures.js';
import {blank,today} from './domain.js';

const key='xb-partners.guest.v1';
const mode='xb-partners.mode';
// 构建公开包时直接折叠 __PARTNER_DEMO__ 判断，移除本机读写逻辑。
const session={};
function read(k){try{return localStorage.getItem(k)??session[k]}catch{return session[k]}}
export function preference(k,value){
  if(value===undefined)return read(k);
  session[k]=value;
  try{localStorage.setItem(k,value)}catch{/* 用户偏好可以只在会话期间生效 */}
}

export async function api(path,body,format){
  const headers={'X-xBoss':'partner'};
  if(format)headers['X-Format']=format;
  else if(body)headers['Content-Type']='application/json';
  const res=await fetch(path,{cache:'no-store',headers,method:body?'POST':'GET',body:format?body:JSON.stringify(body)});
  const val=await res.json().catch(()=>null);
  if(!res.ok||!val)throw Error(val?.error||'连接异常，请刷新后重试');
  return val;
}

export class Workspace{
  async init(){
    this.public=(typeof __PARTNER_DEMO__ !== 'undefined' && __PARTNER_DEMO__) || (await api('/env.json')).public!==false;
    return this.open(!this.public&&read(mode)==='private');
  }
  async open(local){
    if(local && this.public)throw Error('公开站点仅开放演示空间');
    if(typeof __PARTNER_DEMO__==='undefined' && local){
      const {data,rev,history}=await api('/api/workspace');
      this.data=data||blank();this.rev=rev;this.history=history;
    }else{
      const saved=JSON.parse(read(key)||'null');
      this.seedDay=saved?.seedDay||today();
      this.rev=saved?.rev||0;
      this.data=saved?.data||demo(this.seedDay);this.history=[];
    }
    this.local=local;
    preference(mode,local?'private':'demo');
  }
  async save(reason,next,reset=false){
    if(this.saving)throw Error('正在保存，请稍候');
    this.saving=true;
    try{
      if(typeof __PARTNER_DEMO__==='undefined' && this.local){
        const item=await api('/api/workspace',{rev:this.rev,reason,data:next});
        if(item.rev===1)this.history=[{rev:0,stamp:'—',reason:'初始空白台账'}];
        this.history=[item,...this.history].slice(0,30);
        this.rev=item.rev;
      }else{
        const write=()=>{
          if((JSON.parse(read(key)||'null')?.rev||0)!==this.rev)throw Error('另一窗口更新了演示数据。请刷新后重试');
          const value=JSON.stringify({rev:this.rev+1,seedDay:reset?today():this.seedDay,data:reset?null:next});
          try{localStorage.setItem(key,value)}
          catch{throw Error('未保存。浏览器存储已满或被禁用，请允许本站保存数据')}
          if(reset)this.seedDay=today();
          this.rev++;
        };
        if(navigator.locks)await navigator.locks.request(key,write);
        else write();
      }
      this.data=next;
    }finally{this.saving=false}
  }
}
