import {actions, levels, skills, types, categories, statuses, shift, blank, today} from './domain.js';

// 全部为程序生成的虚构伙伴、人员和业务记录。日期随首次打开演示的上海日期生成。
export const staff=['林川','江予安','许知远','陈曦','周航','苏晨','沈言','夏青'];
const names=`云启科技 星河数科 远景智联 海拓信息 经纬系统 凌云数智 知行科技 沐光软件 北辰信息 恒拓科技 观澜数据 启航智算 明域科技 长风系统 万象智联 飞跃数科 拓维云创 新锐智能 瑞泽信息 蓝屿科技 远川智算 澜华系统 璟盛科技 云帆数据 安成信通 亦维科技 泽宇信息 青岚智联 宏远科技 元启数科 皓辰云网 智合科技 融达系统 东川数据 浩瀚智算 维创互联 智远信息 华灿科技 天元数科 澄联数智 荣昕系统 砺新云科 蓝岸数智 启明智算 知远数据 云垒科技 佑恒信息 光尘科技 鼎曜智联 锦捷信息 星云算力 鸿泽系统 云杉科技 数澜智联 轻舟信息 飞驰云创 栖谷智能 天启数据 嘉禾数科 卓远智联 长河科技 霁云系统 恒信数智 启元科技 百川智算 铂泰信息 毅行数字 越海科技 城南数科 松岳系统 华岭技术 清远智慧`.split(' ');
const heads='陆明远 赵一鸣 沈清 汪凯 孙文博 李彦 林志远 许峰 吴松 魏明 朱晨 白宇 方奕 何毅 贾林 邵磊 余明 杨安 董辉 袁可 王姝 梁云 杜成 刘易 梁骁'.split(' ');
const surname='周郑程徐陈洪卓付王刘蒋苏叶黄周吴李萧文钟杜唐冯孙马魏林夏赵穆田邢郭黎何柳';
const given='明宇 云帆 俊杰 健 志成 海岚 知行 予安 旭 霖 文哲 启航 天瑜 峰 一航 青 风 宇 博文 泽 丰 承宇 阳 悦 晨 轩 思远 睿 楠 启明 瑜 然 一鸣 远航 宜 嘉宁 沐阳'.split(' ');
const titles=[['总经理','董事长','副总裁','总裁','副总经理'],['业务总监','技术总监','渠道总监','交付总监'],['项目经理','渠道经理','技术经理','客户经理']];
const regions=['华东','华北','华南','华中','西南','西北','东北'];
const industries=['综合制造','综合','政府','医疗','教育'];
const topics=[
 ['复盘本季度订货进度，明确下阶段目标','核对重点项目清单，梳理年末交付计划','确认年度合作目标与算力项目储备','盘点重点行业机会，更新联合跟进计划'],
 ['与管理层确认明年政企市场合作方向','拜访管理团队，确认联合创新中心计划','沟通区域业务布局，确定季度复盘机制','商定下一阶段合作重点与人员安排'],
 ['完成新项目组对接，明确双方分工','确认技术支持接口人与服务响应流程','对接行业团队，完善项目沟通机制','建立交付专班，明确周会安排'],
 ['开展 AI 一体机方案培训及现场演示','组织工程师认证辅导，确认实操计划','完成通用计算新品培训与答疑','讲解本地化部署和模型推理方案'],
 ['共同拜访园区客户，确认算力扩容需求','联合走访制造客户，梳理边缘计算场景','与客户确认样机测试窗口和验收标准','联合拜访数据中心，确认网络改造范围'],
 ['解读季度渠道政策，梳理申报节点','同步服务保障政策及备件申请流程','确认授权范围与项目报备要求','说明新品支持政策和适用条件'],
 ['邀请参加区域伙伴技术交流会','联合举办行业数字化转型沙龙','参与智算生态圆桌，分享交付案例','组织合作伙伴社区开放日']
];
const complaints=[
 ['售后工单转派多次，首轮反馈较慢','指定单一接口人，每天同步进度'],
 ['样机到货周期不确定，影响客户测试排期','与仓库确认可用库存，提供替代测试机'],
 ['联合活动的宣传材料交付太晚','提前两周确认物料清单和定稿时间'],
 ['政策更新后，旧项目如何衔接不清晰','补充存量项目的适用案例并安排答疑'],
 ['部分固件版本的兼容信息难以查询','向产品团队申请维护统一适配清单'],
 ['报价有效期短，项目多次调整预算','补充价格有效期说明并确认复核机制'],
 ['标书技术参数模板版本不统一','复核最新参数，更新公共文档版本号']
];

export function demo(base=today()){
  let state=18417;
  const rand=(n)=>{state=(Math.imul(1664525,state)+1013904223)>>>0;return Math.floor(state*n/4294967296)};
  const at=days=>shift(base,-days), pick=a=>a[rand(a.length)];
  const d=blank();
  d.rules=[1.5,1.2,1,0.5]; d.goals=[85,90,65,90];
  const late=[4,0,7,1,11,15], soon=[17,9,6,23,29];
  names.forEach((name,i)=>{
    const id='p'+i;
    const contacts=levels.map((level,j)=>{
      const z=i+83*j;
      const person=j===0 && i<heads.length?heads[i]:surname[z%surname.length]+given[(z*11+Math.floor(z/5))%given.length];
      const days=j?rand(50)+12:late.includes(i)?[116,108,103,100,98,95][late.indexOf(i)]:soon.includes(i)?[90,88,86,84,83][soon.indexOf(i)]:rand(62)+9;
      return {id:id+'c'+j,name:person,level,title:titles[j][i%titles[j].length],star:j===0,last:at(days),plan:''};
    }).filter((c,j)=>!(j===1&&i>24&&i%3===0));
    const total=8800-i*114+rand(92),a=200+rand(320),b=130+rand(175),c=100+rand(90);
    const sales=[a,b,c,1000-a-b-c].map(k=>Math.round(total*k/1000));
    const owner=staff[i%staff.length];
    const p={id,name,owner,contacts,sales,region:regions[(i*3)%7],tier:i%4===0?'总代':i%4===3?'金牌':'铂金',
      industry:industries[i%5],revenue:total*3+rand(60000),fit:['高','较高','一般'][i%3],strategic:i<46,
      skills:skills.filter((_,j)=>(i+j)%3===0 || (i+2*j)%4===0),
      performance:Math.round(total*0.08),assigned:Math.round(total*0.09),delivery:i%13===9?'有延误':i%6===5?'待核验':'按约履行'};
    d.partners.push(p);
    types.forEach((type,k)=>{
      const value=Math.round(total*[0.061,0.018,0.012,0.004][k]*(0.45+rand(120)/100));
      d.inputs.push({id:'r'+i+'-'+k,pid:id,day:at(20+rand(80)),type,value,qty:k===1?rand(7)+1:1,
        body:['区域交付项目备货垫资','行业解决方案样机联调','联合市场推广专项','技术交流资源支持'][k]});
    });
  });
  const trend=[5,8,7,11,9,6,9,10,8,7,11,9,8,10,7,11,9,13,15,10,8,12,17,14,11,15,19,16];
  let count=0;
  for(let ago=0;ago<180;ago++){
    const total=ago<28?trend[27-ago]:4+rand(11), selected=new Set();
    for(let j=0;j<total;j++){
      let index=rand(ago<14?54:ago<28?46:72);
      if(!ago&&j<5)index=[0,1,2,3,5][j];
      if(j>4 && ago<28 && (j%([19,4,9,5,6,3,11,7,5,9,4,5,8,4][ago%14])===0))index=[...selected][rand(selected.size)];
      else while(selected.has(index))index=(index+1)%(ago<14?54:ago<28?46:72);
      selected.add(index);
      const p=d.partners[index];
      let k=pick([0,0,1,2,2,2,3,3,4,4,4,5,6]);
      if(!ago&&j<5)k=[4,3,1,0,2][j];
      if(k===1&&(late.includes(index)||soon.includes(index)))k=0;
      const c=k===1?p.contacts[0]:p.contacts[1+rand(p.contacts.length-1)];
      d.visits.push({id:'v'+count++,pid:p.id,cid:c.id,author:p.owner,day:at(ago),action:actions[k],
        body:!ago&&j<5?topics[k][0]:pick(topics[k])});
    }
  }
  for(let i=0;i<42;i++){
    const k=(i+1)%7, p=d.partners[(i*3+2)%names.length];
    const status=i<3?statuses[0]:i<8?statuses[1]:statuses[2];
    d.voices.push({id:'s'+i,pid:p.id,owner:p.owner,category:categories[k],source:p.contacts.at(-1).name,
      day:at([0,1,1,2,4,4,4,5,6,6,8,9,9,11,12,12,13,14,15,17,18,18,19,21,22,23,24,24,25,26,27,27,27,29,31,34,35,39,43,45,51,56][i]),body:complaints[k][0],status,reply:i<3?'':complaints[k][1]});
  }
  return d;
}
