import { BaseClientSideWebPart } from '@microsoft/sp-webpart-base';

export default class HelloWorldWebPart extends BaseClientSideWebPart<object> {
  public render(): void {
    console.log('nothing');
  }
}
