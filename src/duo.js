import {blankPlan} from './director.js';
export function duo(){
  return {...blankPlan('A 15-second cinematic phone duo. Blue glass, pale titanium and a slow camera reveal. Hold the final lockup.',15),
    title:'iPhone Duo',background:'#040913',
    shots:[
      {title:'First light',seconds:3,action:'Open on the camera glass. Let a cool light travel along the polished edge.'},
      {title:'The pair',seconds:3,action:'Pull back as the blue display and titanium back glide into view.'},
      {title:'In orbit',seconds:4,action:'Turn the two handsets in opposing directions. Keep the lenses visible.'},
      {title:'Hero',seconds:2,action:'Settle both phones above the iPhone Duo headline.'},
      {title:'Sign-off',seconds:3,action:'Hold “Two perspectives. One experience.” before fading to black.'}
    ],
    code:DUO};
}
const DUO=`// Seconds follow the approved shot boundaries.
const [one,two,three,four,five]=shots;
const reveal=ease(one.start,one.end,t);
const drift=ease(two.start,two.end,t);
const arc=ease(three.start,three.end,t);
const home=ease(four.start,four.end,t);
const wave=sin(PI*arc);
const light=ease(0,.85,t)*(1-ease(duration-.65,duration-.04,t));
const title=ease(four.start+.85,four.end-.1,t);
const subtitle=ease(five.start,five.start+.46,t);
const height=.1+.42*home;
add("group","Titanium handset",{p:[.78+.38*reveal-.2*drift+.24*wave,height+.06*wave,-.1],
  r:[-9+10*reveal-6*wave,26-38*reveal+26*wave+7*home,-10+14*reveal-4*home]});
add("phone","Lens assembly",{parent:"Titanium handset",view:"back",color:"#bdcde0"});
add("group","Blue handset",{p:[-3.9+2.94*drift-.19*wave,height-.19*wave,.25+.38*wave],
  r:[-4+4*home,-42+58*drift-30*wave-10*home,6-11*drift+5*home]});
add("phone","Glass display",{parent:"Blue handset",view:"front",color:"#7596c4"});
add("point","Moving softbox",{p:[mix(-3,3,ease(0,6,t))+1.9*sin(t),2.5,2.1],intensity:8+12*wave,color:"#c4dcff"});
add("directional","Edge light",{p:[-3,1,-3],color:"#608fff",intensity:3});
const pull=ease(.8,two.end,t);
add("camera","Camera",{p:[mix(.15,0,pull)+.58*wave,mix(1.4,0,pull)+.15*wave,mix(1.8,8.3,pull)-.9*wave+.48*home],
  target:[mix(.64,0,pull),mix(1.17,0,pull),0],fov:34,opacity:light});
add("text","Title",{text:"iPhone Duo",size:6.8,y:81+2*(1-title),opacity:title*light,bold:true,color:"#f9fbff"});
add("text","Tagline",{text:"Two perspectives. One experience.",size:3.25,y:89,opacity:subtitle*light,color:"#c1d3e9"});`;
