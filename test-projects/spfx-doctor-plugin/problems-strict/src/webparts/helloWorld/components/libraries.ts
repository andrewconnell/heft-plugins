// What a project gets in its bundle by mistake. These packages are in
// every SPFx project, because the build tools use them. Not all of them
// have types.

// @ts-ignore
import ms from 'ms';
// @ts-ignore
import oldMs from '../../../../node_modules/finalhandler/node_modules/ms';
// @ts-ignore
import { pick } from 'lodash';
// @ts-ignore
import { escape } from '@microsoft/sp-lodash-subset/lib/index';

export { ms, oldMs, pick, escape };
