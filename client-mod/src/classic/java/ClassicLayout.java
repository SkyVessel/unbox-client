package dev.unbox.client;
/** Shared responsive metrics. Version-specific rendering stays in each native backend. */
final class ClassicLayout {
 final double pixels,width,height;
 ClassicLayout(int pixelWidth,int pixelHeight,double density){pixels=Math.min(pixelWidth/1440.,pixelHeight/810.)*density;width=pixelWidth/pixels;height=pixelHeight/pixels;}
 int x(double x,double y){return (int)Math.round(x+(width-1440)/2);}
 int y(double x,double y){return (int)Math.round(y+(height-810)/2);}
}
