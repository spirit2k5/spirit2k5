const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=fs.readFileSync(require.resolve('../previews/isiyalo/staff.js'),'utf8');
const helpers=source.slice(source.indexOf('  function applyDefaultRoom('),source.indexOf('  // Progressive presentation layer'));
function harness(){
 const nodes={};
 const node=value=>({value,dataset:{},listeners:{},addEventListener(type,fn){this.listeners[type]=fn;}});
 for(const prefix of ['window','event']){nodes[prefix+'-form']=node('');nodes[prefix+'-room']=node('room-one');nodes[prefix+'-room'].options=[{value:prefix==='event'?'':'room-one'},{value:'room-two'}];nodes[prefix+'-practitioner']=node('person-one');}
 nodes['event-status']=node('booked');
 const context={$:id=>nodes[id],state:{people:[{id:'person-one',default_room_id:'room-two'},{id:'person-two',default_room_id:'room-one'}],rooms:[{id:'room-one',active:true},{id:'room-two',active:true}]}};
 vm.createContext(context);vm.runInContext(helpers,context);
 for(const prefix of ['window','event'])vm.runInContext(`bindRoomDefaults('${prefix}')`,context);
 return {nodes,context,apply:prefix=>vm.runInContext(`applyDefaultRoom('${prefix}')`,context)};
}
test('new availability and appointments suggest the selected practitioner room',()=>{
 const h=harness();for(const prefix of ['window','event']){h.apply(prefix);assert.equal(h.nodes[prefix+'-room'].value,'room-two');h.nodes[prefix+'-practitioner'].value='person-two';h.nodes[prefix+'-practitioner'].listeners.change();assert.equal(h.nodes[prefix+'-room'].value,'room-one');}
});
test('room defaults preserve saved edits and explicit choices until form reset',()=>{
 const h=harness(),{nodes}=h;
 nodes['window-form'].dataset.editId='saved-window';h.apply('window');assert.equal(nodes['window-room'].value,'room-one');delete nodes['window-form'].dataset.editId;
 nodes['window-room'].listeners.change();h.apply('window');assert.equal(nodes['window-room'].value,'room-one');
 nodes['window-form'].listeners.reset();h.apply('window');assert.equal(nodes['window-room'].value,'room-two');
 nodes['event-room'].value='';nodes['event-room'].listeners.change();h.apply('event');assert.equal(nodes['event-room'].value,'');
});
test('inactive or absent defaults fall back safely and whole-schedule blocks stay blank',()=>{
 const h=harness();h.context.state.rooms[1].active=false;h.apply('window');assert.equal(h.nodes['window-room'].value,'room-one');h.apply('event');assert.equal(h.nodes['event-room'].value,'');
 h.context.state.rooms[1].active=true;h.nodes['event-status'].value='blocked';h.apply('event');assert.equal(h.nodes['event-room'].value,'');
 h.context.state.people[0].default_room_id=null;h.apply('window');assert.equal(h.nodes['window-room'].value,'room-one');
});
