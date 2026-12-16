// Two independent components share the existing local, asynchronous WebGL engine.
import './album-glass-full';
import './space-nav-glass';
import './login-glass-action';
import {mountOfficialAdminStatCards} from './official-admin-stat-cards';
import {mountOfficialPlayCards} from './official-play-cards';
import {mountOfficialAlbumUpload} from './official-album-upload';
import {mountOfficialTimelinePopover} from './official-timeline-popover';
import {mountAccountGlassPopover} from './account-glass-popover';
import {mountLoginInputError} from './login-input-error';

if(document.body?.dataset.glassPage==='admin')mountOfficialAdminStatCards();
else if(document.body?.dataset.glassPage==='space'){
  mountOfficialPlayCards();
  mountOfficialAlbumUpload();
  mountOfficialTimelinePopover();
  mountAccountGlassPopover();
  mountLoginInputError();
}
