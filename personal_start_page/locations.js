// Reference locations for ambiguous Korean city names. No weather data is stored here.
// GeoNames: https://www.geonames.org/1841811/gwangju.html
// GeoNames: https://www.geonames.org/1841810/gwangju.html
const GWANGJU_METROPOLITAN=Object.freeze({
  name:'광주광역시',region:'광주광역시',country:'대한민국',latitude:35.15472,longitude:126.91556,timezone:'Asia/Seoul'
});
const GWANGJU_GYEONGGI=Object.freeze({
  name:'광주시',region:'경기도',country:'대한민국',latitude:37.41000,longitude:127.25722,timezone:'Asia/Seoul'
});
const aliases=new Map();
for(const alias of ['광주','광주시','gwangju','kwangju','광주,대한민국','광주,한국','gwangju,kr','gwangju,southkorea'])aliases.set(alias,[GWANGJU_METROPOLITAN,GWANGJU_GYEONGGI]);
for(const alias of ['광주광역시','광주광역시,대한민국','광주,광주광역시','gwangjumetropolitancity'])aliases.set(alias,[GWANGJU_METROPOLITAN]);
for(const alias of ['경기도광주','경기도광주시','경기광주','경기광주시','광주,경기도','광주시,경기도','gwangju,gyeonggi','gwangju,gyeonggi-do'])aliases.set(alias,[GWANGJU_GYEONGGI]);

export function knownCityMatches(query) {
  const key=query.normalize('NFC').trim().toLowerCase().replace(/\s+/gu,'');
  const matches=aliases.get(key);
  return matches ? matches.map(location=>({...location})) : null;
}
