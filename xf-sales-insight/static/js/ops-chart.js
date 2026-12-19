/* 带键盘可达数据点的经营图。保留公用零点，金额与表格值由后端从整数分计算。 */
(() => {
  "use strict";
  const ns="http://www.w3.org/2000/svg";
  // Fit actual glyphs after browser font fallback. Never abbreviate a value or its sign.
  function fit(node,width,isLabel=false) {
    if(node.getComputedTextLength()<=width)return;
    if(isLabel && node.getComputedTextLength()>width*1.18) {
      const chars=[...node.textContent], suffix=/[A-Za-z0-9]/.test(node.textContent);
      for(let n=chars.length-1;n>=2;n--) {
        const end=suffix?Math.min(4,Math.ceil(n/2)):0;
        node.textContent=chars.slice(0,n-end).join("")+"…"+(end?chars.slice(-end).join(""):"");
        if(node.getComputedTextLength()<=width)return;
      }
    }
    node.setAttribute("textLength",width);
    node.setAttribute("lengthAdjust","spacingAndGlyphs");
  }
  const standard=new Intl.NumberFormat("zh-CN",{maximumFractionDigits:2});
  const fine=new Intl.NumberFormat("zh-CN",{maximumFractionDigits:6});
  // 一分钱是 0.000001 万元。同图混有大额与零星调整时保留方向和精度。
  function pretty(n) {
    if (!n) return "0";
    if (Math.abs(n)<.000001) return n>0?"<0.000001":">−0.000001";
    return (Math.abs(n)<.01?fine:standard).format(n);
  }
  const scale=(min,max)=> {
    if(min===max) return [Math.min(0,min),Math.max(1,max)];
    return [Math.min(min,0),Math.max(max,0)];
  };
  function el(parent,tag,attrs,value) {
    const n=document.createElementNS(ns,tag);
    for (const [k,v] of Object.entries(attrs)) n.setAttribute(k,v);
    if (value!=null) n.textContent=value;
    parent.appendChild(n);return n;
  }
  function paint(host,chart,width,activate) {
    const pts=chart.points, narrow=width<480, line=chart.type==="line" && pts.length>1;
    host.replaceChildren();
    if(!pts.length) {host.innerHTML='<p class="quiet">当前口径没有可绘制的数值。</p>';return;}
    const w=Math.max(238,Math.round(width)), row=narrow?36:34;
    const h=line?(narrow?200:226):pts.length*(pts.length>=4?row:row+6)+8;
    const svg=el(host,"svg",{viewBox:`0 0 ${w} ${h}`,class:"op-plot",role:"group","aria-label":chart.title});
    const defs=el(svg,"defs",{});
    const colors=[["#308c9e","#72e3cc"],["#cf8c58","#ffda96"]];
    colors.forEach((palette,i)=>{
      const grad=el(defs,"linearGradient",{id:"ops-fill-"+i,x1:"0",x2:"1",y1:"0",y2:"0"});
      palette.forEach((color,j)=>el(grad,"stop",{offset:j,"stop-color":color}));
    });
    const values=pts.map(p=>p.value);
    const [min,max]=scale(Math.min(...values),Math.max(...values));
    const span=max-min||1;
    const tooltip=document.createElement("div");
    tooltip.className="plot-tip";tooltip.hidden=true;host.append(tooltip);
    function target(p,i,x,y,hit) {
      const g=el(svg,"g",{class:"plot-point",tabindex:"0",role:"button","aria-label":p.label+" "+p.display});
      el(g,"rect",{...hit,rx:6,class:"plot-hit",fill:"transparent"});
      const show=()=>{
        const meaning=activate(p,true);
        tooltip.textContent=`${p.label}  ·  ${p.display}${meaning?"　"+meaning:""}`;
        tooltip.hidden=false;
        const offset=Math.min(w-tooltip.offsetWidth-2,Math.max(2,x-tooltip.offsetWidth/2));
        tooltip.style.left=offset+"px";
        tooltip.style.top=(y>49?y-tooltip.offsetHeight-12:y+12)+"px";
      };
      const hide=()=>tooltip.hidden=true;
      g.addEventListener("pointerenter",show);g.addEventListener("focus",show);
      g.addEventListener("pointerleave",hide);g.addEventListener("blur",hide);
      g.addEventListener("click",()=>{show();activate(p,false);});
      g.addEventListener("keydown",e=>{
        if(e.key==="Enter" || e.key===" ") {e.preventDefault();activate(p,false);}
        if(["ArrowDown","ArrowRight","ArrowUp","ArrowLeft"].includes(e.key)){
          e.preventDefault();const d=["ArrowDown","ArrowRight"].includes(e.key)?1:-1;
          svg.querySelectorAll(".plot-point")[(i+pts.length+d)%pts.length].focus();
        }
      });
      return g;
    }
    if (!line) {
      const longest=Math.max(...pts.map(p=>[...p.label].reduce((n,c)=>n+(c.charCodeAt(0)>255?1:.58),0)));
      const left=Math.min(w*.33,Math.max(narrow?56:77,Math.ceil(longest*13+16)));
      const maxNum=Math.max(...values.map(v=>pretty(v).length));
      const right=Math.max(55,Math.min(w*.34,maxNum*7.7+17));
      const inner=w-left-right;
      const x=v=>left+(v-min)/span*inner;
      const origin=x(0);
      const spacing=(h-8)/pts.length;
      el(svg,"path",{d:`M${origin} 2V${h-2}`,class:"axis"});
      pts.forEach((p,i)=>{
        const y=4+(i+.5)*spacing;
        const end=x(p.value);
        const g=target(p,i,end,y,{x:0,y:y-spacing/2,width:w,height:spacing});
        fit(el(g,"text",{x:4,y:y+4,class:"category"},p.label),left-11,true);
        el(g,"rect",{x:left,y:y-5.5,width:inner,height:11,rx:3,class:"plot-track"});
        const shade=chart.type==="diverging" && p.value>0?1:0;
        const length=Math.max(1,Math.abs(end-origin));
        if (p.value) el(g,"rect",{x:p.value<0?origin-length:origin,y:y-5.5,width:length,height:11,
          rx:Math.min(3,length/2),fill:`url(#ops-fill-${shade})`,class:"plot-fill"});
        fit(el(g,"text",{x:w-4,y:y+4,"text-anchor":"end",class:"point-value"},pretty(p.value)),right-12);
      });
    } else {
      const left=Math.min(w*.3,Math.max(52,16+Math.max(pretty(min).length,pretty(max).length)*6.8)), top=22, base=h-31, step=(w-left-22)/(pts.length-1);
      const x=i=>left+step*i, y=v=>base-(v-min)/span*(base-top);
      for (let i=0;i<=3;i++) {
        const v=min+span*i/3, yy=y(v);
        el(svg,"path",{d:`M${left-2} ${yy}H${w-5}`,class:"gridline"});
        fit(el(svg,"text",{x:left-9,y:yy+4,"text-anchor":"end",class:"tick"},pretty(v)),left-12);
      }
      const d=pts.map((p,i)=>`${i?"L":"M"}${x(i)} ${y(p.value)}`).join(" ");
      const grad=el(defs,"linearGradient",{id:"plot-area",x1:"0",x2:"0",y1:"0",y2:"1"});
      [0,1].forEach(i=>el(grad,"stop",{offset:i,"stop-color":"#69d9d1","stop-opacity":i?.015:.24}));
      el(svg,"path",{d:d+`L${x(pts.length-1)} ${y(0)}H${left}Z`,fill:"url(#plot-area)"});
      el(svg,"path",{d,fill:"none",stroke:"#84e5d9","stroke-width":2.4,"stroke-linejoin":"round"});
      const interval=Math.max(1,Math.ceil(48/step));
      pts.forEach((p,i)=>{
        const px=x(i), py=y(p.value);
        const g=target(p,i,px,py,{x:px-Math.min(step/2,28),y:0,width:Math.min(step,56),height:base});
        el(g,"circle",{cx:px,cy:py,r:i===pts.length-1?5:3.7,class:"point-dot"});
        if(i===pts.length-1 || (i%interval===0 && i+interval<=pts.length-1)){
          const date=/^\d{6}$/.test(p.label)?p.label.slice(2,4)+"."+p.label.slice(4):p.label;
          el(g,"text",{x:px,y:base+21,class:"tick","text-anchor":"middle"},date);
        }
      });
    }
  }
  XF.ops.chart=(host,chart,activate)=>{
    let size=0;
    const observer=new ResizeObserver(()=>{
      const w=host.clientWidth;
      if(w>0 && w!==size) {size=w;paint(host,chart,size,activate);}
    });
    observer.observe(host);
    return ()=>observer.disconnect();
  };
})();
