'use strict';
// Explicit desktop development entry. Does not change persistent environment or launch a browser.
const hasFormalConfig=['COUPLE_PUBLIC_ORIGIN','COUPLE_MINI_APP_ID','COUPLE_MINI_APP_SECRET','COUPLE_MINI_BINDING_KEY_HEX'].some(key=>Boolean(process.env[key]));
if(process.env.NODE_ENV==='production'||hasFormalConfig||(process.env.COUPLE_PORT&&process.env.COUPLE_PORT!=='3010'))
 throw new Error('The local WeChat bridge may only run on the existing localhost:3010 development server, without production configuration.');
process.env.COUPLE_MINI_LOCAL_BRIDGE='enabled';
require('./server');
