import * as chart from 'example-chart';

const ANALYTICS: string = 'https://analytics.example.net/collect/js?id=';

export class ScriptsLibrary {
  public readonly help: string = 'https://docs.example.com/scripts';

  public load(id: string): void {
    const script: HTMLScriptElement = document.createElement('script');
    script.async = true;
    script.src = ANALYTICS + encodeURIComponent(id);
    document.head.appendChild(script);
    chart.start();
  }
}
