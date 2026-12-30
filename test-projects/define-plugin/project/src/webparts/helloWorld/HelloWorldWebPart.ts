import { BaseClientSideWebPart } from '@microsoft/sp-webpart-base';

export default class HelloWorldWebPart extends BaseClientSideWebPart<object> {
  public render(): void {
    console.log('api', WEBPACK__API_URL);
    console.log('file', WEBPACK__FROM_FILE);
    console.log('label', APP_LABEL);
    console.log('region', process.env.REGION);
    console.log('mode', process.env.NODE_ENV);
  }
}
