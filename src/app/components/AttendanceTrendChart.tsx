import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer } from "recharts";

type AttendanceTrend = { month: string; subuh: number; ashar: number; maghrib: number };

// Loaded only when the trend panel is rendered, not during initial navigation.
export default function AttendanceTrendChart({ trendData }: { trendData: AttendanceTrend[] }) {
  return (
    <ResponsiveContainer width="100%" height={110}>
      <BarChart data={trendData} barGap={4} barCategoryGap="30%">
        <XAxis dataKey="month" tick={{fontSize:10,fill:"#94a3b8",fontFamily:"'JetBrains Mono',monospace"}} axisLine={false} tickLine={false}/>
        <YAxis domain={[0,100]} tick={{fontSize:10,fill:"#94a3b8",fontFamily:"'JetBrains Mono',monospace"}} axisLine={false} tickLine={false} tickFormatter={v=>`${v}%`} width={28}/>
        <Tooltip contentStyle={{background:"#fff",border:"none",boxShadow:"0 8px 24px rgba(0,0,0,.1)",borderRadius:12,fontSize:12}} formatter={(v:number,n:string)=>[`${v}%`,n==="subuh"?"Subuh":n==="ashar"?"Ashar":"Maghrib"]}/>
        <Bar dataKey="subuh"   name="subuh"   fill="#f59e0b" radius={[4,4,0,0]}/>
        <Bar dataKey="ashar"   name="ashar"   fill="#f97316" radius={[4,4,0,0]}/>
        <Bar dataKey="maghrib" name="maghrib"  fill="#0C4E8C" radius={[4,4,0,0]}/>
      </BarChart>
    </ResponsiveContainer>
  );
}
