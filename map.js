/* map.js — Mapa 2D/3D de zonas horarias para StreamHour.
   Carga perezosa del ArcGIS Maps SDK for JS (CDN AMD) en el primer open().
   Sin build step, coherente con el resto de la app (vanilla + CDN).

   API pública en window.StreamMap:
     open(payload)   -> asegura SDK + vista creada y refresca
     update(payload) -> refresca etiquetas de hora, marcador origen y luz solar
     setMode(is3D)   -> alterna 2D (MapView) / 3D (SceneView)
     screenshot()    -> descarga un PNG de la vista actual

   payload = {
     utcMinutes,      // hora UTC del evento en minutos (0..1439) → etiquetas
     eventInstantMs,  // Date.getTime() del evento → fecha del widget Daylight
     offsetField,     // 'UTC_offset_ST' (por defecto) o 'UTC_offset_DST'
     source           // {lon,lat,name} ubicación de retransmisión | null
   }
*/
(function(){
  const SDK_VER="4.31";
  const TZ_URL="https://services.arcgis.com/P3ePLMYs2RVChkJx/arcgis/rest/services/World_TimeZones/FeatureServer/0";

  let loaded=false, loading=null;
  let M={};                       // refs de módulos tras require()
  let map, view, tzLayer, gfx, daylight;
  let is3D=false, last=null;

  /* ---- carga perezosa del SDK ---- */
  function loadSdk(){
    if(loaded) return Promise.resolve();
    if(loading) return loading;
    loading=new Promise((res,rej)=>{
      const css=document.createElement('link');
      css.rel='stylesheet';
      css.href=`https://js.arcgis.com/${SDK_VER}/esri/themes/dark/main.css`;
      document.head.appendChild(css);
      const s=document.createElement('script');
      s.src=`https://js.arcgis.com/${SDK_VER}/`;
      s.onload=()=>window.require([
        "esri/Map","esri/views/MapView","esri/views/SceneView",
        "esri/layers/FeatureLayer","esri/layers/GraphicsLayer",
        "esri/Graphic","esri/widgets/Daylight"
      ],(Map,MapView,SceneView,FeatureLayer,GraphicsLayer,Graphic,Daylight)=>{
        M={Map,MapView,SceneView,FeatureLayer,GraphicsLayer,Graphic,Daylight};
        loaded=true; res();
      });
      s.onerror=rej;
      document.head.appendChild(s);
    });
    return loading;
  }

  /* ---- etiqueta Arcade: hora local de la franja en el instante del evento ----
     Elige el offset ST o DST según el hemisferio del centroide de la franja y si
     ese hemisferio observa DST en la fecha del evento (n/s booleans). Parsea
     "+HH:MM" sin depender del índice de Mid (1- vs 0-based varía). */
  function labelInfo(p){
    const n=p.northernDst?'true':'false', s=p.southernDst?'true':'false';
    return {
      labelExpressionInfo:{ expression:
        `var lat=Centroid($feature).y;`+               // signo = hemisferio (vale en mercator)
        `var useDst=IIf(lat>=0,${n},${s});`+
        `var o=IIf(useDst,$feature.UTC_offset_DST,$feature.UTC_offset_ST);`+
        `var sign=IIf(Left(o,1)=='+',1,-1);`+            // negativos usan menos Unicode (−, U+2212)
        `var clean=Replace(Replace(o,'+',''),'−','');`+
        `var parts=Split(clean,':');`+
        `var off=sign*(Number(parts[0])*60+Number(parts[1]));`+
        `var t=((${p.utcMinutes}+off)%1440+1440)%1440;`+
        `var h=Floor(t/60); var m=t-h*60;`+
        `return Text(h,'00')+':'+Text(m,'00');`
      },
      symbol:{ type:"text", color:[255,255,255,1],
        haloColor:[15,23,32,1], haloSize:1.4,
        font:{ size:11, weight:"bold" } },
      labelPlacement:"always-horizontal",
      deconflictionStrategy:"static"
    };
  }

  /* ---- crea Map + capas una sola vez ---- */
  function ensureMap(){
    if(map) return;
    tzLayer=new M.FeatureLayer({
      url:TZ_URL,
      title:"Zonas horarias",
      opacity:1,
      renderer:{ type:"simple", symbol:{ type:"simple-fill",
        color:[45,212,167,0.08], outline:{ color:[45,212,167,0.55], width:0.7 } } },
      labelsVisible:true
    });
    gfx=new M.GraphicsLayer({});
    map=new M.Map({ ground:"world-elevation", layers:[tzLayer,gfx] });
  }

  /* ---- crea la vista (2D o 3D) ---- */
  function makeView(){
    const common={ container:"mapView", map };
    if(is3D){
      view=new M.SceneView({ ...common,
        qualityProfile:"high",
        environment:{ lighting:{ type:"sun", directShadowsEnabled:true } } });
      daylight=new M.Daylight({ view, playSpeedMultiplier:2 });
      view.ui.add(daylight,"top-right");
    } else {
      view=new M.MapView({ ...common, constraints:{ snapToZoom:false } });
    }
    return view.when();
  }

  /* ---- aplica el payload sobre una vista ya creada ---- */
  function refresh(p){
    if(!p) return;
    tzLayer.labelingInfo=[ labelInfo(p) ];
    // marcador de origen
    gfx.removeAll();
    if(p.source){
      const {lon,lat,name}=p.source;
      gfx.add(new M.Graphic({ geometry:{ type:"point", longitude:lon, latitude:lat },
        symbol:{ type:"simple-marker", style:"circle", color:[255,93,93,1],
          size:11, outline:{ color:[255,255,255,1], width:1.5 } } }));
      gfx.add(new M.Graphic({ geometry:{ type:"point", longitude:lon, latitude:lat },
        symbol:{ type:"text", text:"📡 "+name, color:[255,255,255,1],
          haloColor:[192,57,43,1], haloSize:1.6, yoffset:14,
          font:{ size:12, weight:"bold" } } }));
    }
    // luz solar acorde al instante del evento (3D). Mutar .date (no reemplazar el
    // objeto) para no romper el binding del widget Daylight.
    if(is3D && view && p.eventInstantMs && view.environment && view.environment.lighting){
      view.environment.lighting.date=new Date(p.eventInstantMs);
    }
  }

  /* ---- alterna 2D/3D conservando el encuadre ---- */
  async function setMode(to3D){
    await loadSdk();
    ensureMap();
    if(view && to3D===is3D) return;
    let center=[0,20], zoom=1;
    if(view){
      try{ center=[view.center.longitude, view.center.latitude]; zoom=view.zoom; }catch(e){}
      view.map=null;        // en 4.x view.destroy() destruye también el Map → desvincular antes
      view.container=null; view.destroy(); view=null; daylight=null;
    }
    is3D=to3D;
    map.basemap = is3D ? "satellite" : "dark-gray-vector";
    await makeView();
    try{ view.center=center; view.zoom=zoom; }catch(e){}
    refresh(last);
  }

  /* ---- API ---- */
  async function open(payload){
    last=payload;
    await loadSdk();
    if(!view) await setMode(is3D); else refresh(payload);
  }
  function update(payload){ last=payload; if(view) refresh(payload); }
  // captura el lienzo WebGL actual como dataURL PNG (sin descargar). null si no hay vista.
  async function capture(){
    if(!view) return null;
    await view.when();
    // espera a que terminen de cargar tiles/etiquetas para no capturar a medias
    if(view.updating){ await new Promise(res=>{ const h=view.watch('updating',u=>{ if(!u){ h.remove(); res(); } }); }); }
    const shot=await view.takeScreenshot({ format:"png" });
    return shot.dataUrl;
  }
  async function screenshot(){
    const url=await capture(); if(!url) return;
    const a=document.createElement('a');
    a.href=url; a.download="event-timezones-map.png"; a.click();
  }
  function resize(){ if(view && typeof view.resize==='function') view.resize(); }

  window.StreamMap={ open, update, setMode, screenshot, capture, resize, is3D:()=>is3D };
})();
