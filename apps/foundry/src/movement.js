// Combat Zones, Move To and Reachable. Positions are declared by the table.

export const zones=Array.from({length:5},(_,i)=>[String(i+1),'Zone '+(i+1)])
export function zone(value){
  const n=Number(value)
  return Number.isInteger(n) && n>=1 && n<=5?n:null
}

export function moveTo(start,end,immobile){
  if(!zone(start)||!zone(end))return null
  const attempted=Math.abs(end-start),prevented=Math.min(attempted,immobile),moved=attempted-prevented
  return {attempted,prevented,moved,end:Number(start)+Math.sign(end-start)*moved}
}
