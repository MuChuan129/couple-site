import {startSharedControls} from './shared-controls';
// Two independent components share the existing local, asynchronous WebGL engine.
import './album-glass-full';
import {startTravelControls} from './official-travel-controls';
import {mountOfficialAlbumControls} from './official-album-controls';
import './space-nav-glass';
import './login-glass-action';
import {mountOfficialAdminStatCards} from './official-admin-stat-cards';
import {mountOfficialPlayCards} from './official-play-cards';
import {mountOfficialAlbumUpload} from './official-album-upload';
import {mountOfficialTimelinePopover} from './official-timeline-popover';
import {mountAccountGlassPopover} from './account-glass-popover';
import {mountLoginInputError} from './login-input-error';
import {mountHeroGlassControls} from './hero-glass-controls';
import {mountOfficialSessionMenu} from './official-session-menu';
import {mountOfficialSelfMoodBadge} from './official-self-mood-badge';
import {mountOfficialSiteToasts} from './official-site-toasts';
import {mountOfficialNativeButtons} from './official-personal-buttons';

if(document.body?.dataset.glassPage==='admin'){mountOfficialAdminStatCards();mountOfficialNativeButtons();mountOfficialSiteToasts();}
else if(document.body?.dataset.glassPage==='space'){
  mountOfficialPlayCards();
  mountOfficialAlbumUpload();
  mountOfficialAlbumControls();
  startTravelControls();
  mountOfficialTimelinePopover();
  mountAccountGlassPopover();
  mountLoginInputError();
  mountHeroGlassControls();
  mountOfficialSessionMenu();
  mountOfficialSelfMoodBadge();
  mountOfficialSiteToasts();
  mountOfficialNativeButtons();
}else if(document.body?.dataset.glassPage==='register')mountOfficialNativeButtons();

if(['admin','space','register'].includes(document.body?.dataset.glassPage))startSharedControls();
