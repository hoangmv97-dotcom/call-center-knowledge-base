const ticketDepartments=[
 ['brand','Brand','#71cbff','BR'],['cx','Customer Experience','#56d8be','CX'],['martech','MarTech','#ccacff','MT'],
 ['it','IT','#ffbd66','IT'],['sales','Sales','#ff9abd','SA'],['promotion','Promotion','#c0de73','PR'],
 ['customer-development','Phát Triển Khách Hàng','#89b7ff','KH'],['accounting','Kế Toán','#fac888','KT'],
 ['legal','Legal','#e0b1f7','LG'],['communications','Truyền Thông','#75e3f4','TT'],['hr','Nhân Sự','#ffaa96','NS'],
 ['call-center-leader','Call Center Leader','#91dfad','CL'],
 ['hotline','Hotline','#60d6ff','HL'],['quality-assurance','Quality Assurance','#b6c4ff','QA'],
 ['outbound','Outbound','#ffad77','OB']
];
// Store a stable identifier. Only the UI uses list positions.
function ticketView(record,departments=ticketDepartments){
 const {department,files=[],...rest}=record;
 return {...rest,dep:departments.findIndex(([id])=>id===department),files:files.map(f=>f.name)}
}

const originalHours=[2,8,24];
function ticketOptionIds(){return {teams:[],departments:[],priorities:[],states:[]}}
function inactiveOption(config,key,index){
 return config.hidden[key].includes(index)||config.removed[key].includes(index)
}
function ticketDefaults(){
 return {
  revision:0,agents:[],emails:[],strictAgent:false,
  teams:['Hotline Team','Outbound Team'],departments:ticketDepartments.map(d=>d.slice()),
  priorities:['Cao','Trung bình','Thấp'],hours:originalHours.slice(),
  states:['Chờ tiếp nhận','Đang xử lý','Đã đóng'],
  hidden:ticketOptionIds(),removed:ticketOptionIds(),fileCount:5,fileMB:10
 }
}
function responseHours(settings,t,priority){
 if(t&&t.priority===priority)return t.responseHours??originalHours[priority]??settings.hours[priority];
 return settings.hours[priority]
}
