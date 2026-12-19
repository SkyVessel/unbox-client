export type CapeDrawing={name:string;width:number;bytes:Uint8ClampedArray};
export function mountStudio(root:HTMLElement,options:{
 draftKey:string;
 initial?:CapeDrawing;
 onSave:(name:string,width:number,pixels:Uint8ClampedArray)=>Promise<string>;
 onExport:(name:string,png:string)=>Promise<string>;
}):()=>void;
