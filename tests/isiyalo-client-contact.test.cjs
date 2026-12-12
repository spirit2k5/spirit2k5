const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const staff=fs.readFileSync(require.resolve('../previews/isiyalo/staff.js'),'utf8');
const helpers=staff.slice(staff.indexOf('  function clientContactValues('),staff.indexOf('  async function createBookingRequest('));

function harness(rpc=async()=>({data:null})){
 const nodes={};
 for(const prefix of ['booking-client','client-contact']){
  nodes[prefix+'-name']={value:''};nodes[prefix+'-email']={value:'',checkValidity(){return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(this.value);}};nodes[prefix+'-notifications']={checked:false};
 }
 nodes['client-contact-form']={dataset:{},reset(){for(const suffix of ['name','email'])nodes['client-contact-'+suffix].value='';nodes['client-contact-notifications'].checked=false;}};
 nodes['client-contact-summary']={textContent:''};nodes['client-contact-panel']={hidden:true,scrollIntoView(){}};
 const context={contactRevision:0,epoch:0,state:{demo:false,user:{id:'admin-1'},member:{role:'admin'}},$:id=>nodes[id],client:{rpc},core:{dayLabel:v=>v,dateKey:v=>v.slice(0,10),clock:()=> '10:00'},personName:()=> 'Practitioner',selectStaffTab:()=>{},matchMedia:()=>({matches:true})};
 context.isAdmin=()=>context.state.member?.role==='admin';vm.createContext(context);vm.runInContext(helpers,context);return {context,nodes};
}
const item={id:'request-1',practitioner_id:'practitioner-1',starts_at:'2026-12-15T08:00:00Z',status:'pending'};

test('client email contact supports explicit opt-out and rejects incomplete/control inputs',()=>{
 const {context,nodes}=harness();nodes['booking-client-name'].value=' Alice Example ';nodes['booking-client-email'].value='Alice@Example.co.za';
 const contact=vm.runInContext("clientContactValues('booking-client')",context);
 assert.equal(contact.email,'alice@example.co.za');assert.equal(contact.notifications,false);
 nodes['booking-client-email'].value='';assert.throws(()=>vm.runInContext("clientContactValues('booking-client')",context));
 nodes['booking-client-email'].value='alice@example.co.za';nodes['booking-client-name'].value='Alice\nExample';assert.throws(()=>vm.runInContext("clientContactValues('booking-client')",context));
});
test('practitioner cannot open administrator client email contacts',async()=>{
 let calls=0;const {context}=harness(async()=>{calls++;return {data:null};});context.state.member={role:'practitioner'};
 await assert.rejects(vm.runInContext(`openClientContact('request',${JSON.stringify(item)})`,context));assert.equal(calls,0);
});
test('a response arriving after sign-out cannot restore private contact fields',async()=>{
 let resolve;const deferred=new Promise(r=>resolve=r),{context,nodes}=harness(()=>deferred);
 const pending=vm.runInContext(`openClientContact('request',${JSON.stringify(item)})`,context);
 context.epoch++;context.state={demo:false,user:null,member:null};vm.runInContext('clearClientContact()',context);
 resolve({data:{name:'Private client',email:'private@example.invalid',notifications:true}});await pending;
 assert.equal(nodes['client-contact-name'].value,'');assert.equal(nodes['client-contact-email'].value,'');assert.equal(nodes['client-contact-panel'].hidden,true);
 assert.equal(nodes['client-contact-form'].dataset.sourceId,undefined);
});
test('demo contact editing stays in memory and clears when the panel is closed',async()=>{
 let calls=0;const {context,nodes}=harness(async()=>{calls++;return {data:null};});context.state.demo=true;context.state.demoContacts={'request/request-1':{name:'Demo client',email:'demo@example.invalid',notifications:false}};
 await vm.runInContext(`openClientContact('request',${JSON.stringify(item)})`,context);assert.equal(calls,0);assert.equal(nodes['client-contact-email'].value,'demo@example.invalid');
 vm.runInContext('clearClientContact()',context);assert.equal(nodes['client-contact-email'].value,'');assert.equal(nodes['client-contact-panel'].hidden,true);
});
