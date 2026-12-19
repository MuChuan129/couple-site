'use strict';

// Only for local website self-registration. Keep legacy login and password
// management separate: existing accounts are not validated against this policy.
const RULES_VERSION=2;
const reserved=new Set(['lyz','sqq','admin','root','system','administrator']);
const outsideUsername=/[^\p{Unified_Ideograph}〇A-Za-z0-9]/u;
const loneSurrogate=/[\uD800-\uDFFF]/u;
const asciiLower=value=>value.replace(/[A-Z]/g,letter=>letter.toLowerCase());

function withinCodePoints(value,min,max){
  if(typeof value!=='string'||value.length>max*2)return false;
  let length=0;
  for(const _ of value)if(++length>max)return false;
  return length>=min;
}
function normalizeUsername(value){
  if(!withinCodePoints(value,3,6)||outsideUsername.test(value))return null;
  return asciiLower(value);
}
function isReservedUsername(value){
  return typeof value==='string'&&reserved.has(asciiLower(value));
}
function isValidPassword(value){
  // Preserve whitespace and the complete string. The UTF-8 password encoder
  // would replace an unpaired surrogate rather than preserve the input.
  return withinCodePoints(value,6,12)&&!loneSurrogate.test(value);
}
module.exports={RULES_VERSION,normalizeUsername,isReservedUsername,isValidPassword};
