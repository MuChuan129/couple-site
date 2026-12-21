'use strict';
// Dates are inclusive calendar days in UTC+08. Today and the three prior
// dates stay locked even when crossing a month, year or leap day.
const DAY=86400000;
function diaryCalendar(now=Date.now()){
  const local=now+8*3600000;
  const day=ms=>new Date(ms).toISOString().slice(0,10);
  return {today:day(local),unlocksThrough:day(local-4*DAY)};
}
module.exports=diaryCalendar;
