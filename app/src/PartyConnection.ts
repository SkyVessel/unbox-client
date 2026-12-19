import {Channel} from '@tauri-apps/api/core';
import {call} from './bridge';

type Packet = {type:'open'|'close'} | {type:'message';data:string};

export class PartyConnection {
  private key = crypto.randomUUID();
  private queue: Promise<unknown> = Promise.resolve();
  private opening?: Promise<string>;
  readyState: 'connecting'|'open'|'closed' = 'connecting';
  answered = false;
  onopen = () => {};
  onclose = () => {};
  onmessage: (event:{data:string}) => void = () => {};

  open(offer?:string) {
    const events = new Channel<Packet>(packet => {
      if (this.readyState === 'closed') return;
      if (packet.type === 'open') {
        this.readyState = 'open';
        this.onopen();
      } else if (packet.type === 'message') {
        this.onmessage(packet);
      } else {
        this.close();
      }
    });
    this.opening = call<string>('party_rtc_open',{key:this.key,data:offer,events});
    return this.opening;
  }

  async accept(answer:string) {
    await call('party_rtc',{op:'answer',key:this.key,data:answer});
    this.answered = true;
  }

  send(data:string) {
    if (this.readyState !== 'open') throw Error('Party connection closed');
    this.queue = this.queue.then(() => {
      if(this.readyState === 'open') return call('party_rtc',{op:'send',key:this.key,data});
    }).catch(() => this.close());
  }

  close() {
    if (this.readyState === 'closed') return;
    this.readyState = 'closed';
    this.onclose();
    void this.opening?.catch(() => {}).then(() => call('party_rtc',{op:'close',key:this.key})).catch(() => {});
  }
}
