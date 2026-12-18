import * as THREE from "../../vendor/three.module.min.js";

// Small flock with articulated wings. Each bird banks through a different depth
// along the same route above the peaks. Canvas dimensions follow the painted sky.
export function flock(canvas) {
  const renderer = new THREE.WebGLRenderer({canvas,antialias:true,alpha:true});
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(42,1,.1,150);
  const feather = new THREE.MeshBasicMaterial({color:0x192944, side:THREE.DoubleSide,
    transparent:true,opacity:.79,depthWrite:false});
  const shape = new THREE.Shape();
  shape.moveTo(-.15,0); shape.quadraticCurveTo(-.27,.68,.16,1.35);
  shape.quadraticCurveTo(-.02,.7,.24,.01);
  const wing = new THREE.ShapeGeometry(shape);
  const body = new THREE.SphereGeometry(.12,8,6);
  const birds = [[0,0,0],[-1,-.24,-2],[-2.1,-.46,-.5],[-.69,.18,-.8],[-1.7,.26,-1.6],[-3,.44,-3]].map(([x,y,z],i)=>{
    const bird=new THREE.Group(), torso = new THREE.Mesh(body,feather);
    torso.scale.set(4,.74,1); bird.add(torso);
    const wings = [1,-1].map(sign => {
      const part = new THREE.Mesh(wing,feather);
      part.scale.y=sign; bird.add(part);return part;
    });
    bird.scale.setScalar(.072+.013*Math.sin(i)); scene.add(bird);
    return {x,y,z,bird,wings};
  });
  let last=-1;
  return {
    dispose() {
      renderer.clear();
      wing.dispose(); body.dispose(); feather.dispose();
      renderer.dispose();
    },
    resize(w,h) {
      camera.aspect=w/h;camera.updateProjectionMatrix();
      renderer.setPixelRatio(Math.min(1.55,devicePixelRatio));renderer.setSize(w,h,false);
    },
    render(t,frame) {
      if (t-last<1/30) return;
      last=t;
      const u=((t+37)%102)/102;
      const cx = frame.x+frame.w*(1.16*u+.1), cy=frame.y+frame.h*(.28+.045*Math.sin(u*10));
      birds.forEach(({x,y,z,bird,wings},i)=>{
        const depth=16-z, span=2*depth*Math.tan(21*Math.PI/180);
        bird.position.set((cx/innerWidth-.5)*span*camera.aspect+x*.45,
          (.5-cy/innerHeight)*span+y*.46+Math.sin(.94*t+i)*.038,-depth);
        bird.rotation.z=.12*Math.cos(u*10)+.07*Math.sin(t*.74+i);
        bird.rotation.x=.45+.16*Math.sin(t*.46+i);
        const glide=Math.max(0,Math.sin(.95*t+i*.56));
        const beat=.18+glide*Math.sin(t*6.9+i*1.77)*.65;
        wings[0].rotation.x=Math.PI/2-beat;
        wings[1].rotation.x=Math.PI/2+beat;
      });
      renderer.render(scene,camera);
    }
  };
}
