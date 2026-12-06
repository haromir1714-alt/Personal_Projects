// Synthetic values used only by automated tests, never by the running app.
export const weatherFixture=()=>({
  current:{time:'2026-12-05T14:00',temperature_2m:7.4,apparent_temperature:4.1,relative_humidity_2m:61,wind_speed_10m:11.2,weather_code:2,is_day:1},
  daily:{temperature_2m_max:[9.3],temperature_2m_min:[1.2],precipitation_probability_max:[20]}
});
export const cityFixture=(name='광주')=>({results:[{name,country:'대한민국',admin1:'광주광역시',latitude:35.15472,longitude:126.91556,timezone:'Asia/Seoul'}]});
export const storyFixture=(id=1)=>({id,type:'story',title:`Test technology story ${id}`,url:`https://example.com/story/${id}`,score:100,descendants:12,time:1796446800});
export const memoryStorage=()=>{
  const values=new Map();
  return {getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,value)};
};
