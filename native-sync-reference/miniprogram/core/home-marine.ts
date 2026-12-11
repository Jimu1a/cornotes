export const homeMarineOptions = [
  ['clown', '小丑鱼'], ['seahorse', '海马'], ['puffer', '河豚'], ['ray', '小鳐鱼'],
  ['turtle', '海龟'], ['jelly', '水母'], ['octopus', '小章鱼'], ['shrimp', '小龙虾'],
  ['dolphin', '小海豚'], ['whale', '小鲸鱼'], ['starfish', '海星'], ['nudibranch', '海兔'],
  ['squid', '小鱿鱼'], ['sponge', '海绵'],
].map(([id, name]) => ({ id, name, src: '/assets/reef-appearance/marine-' + id + '.png' }));

export const homeMarineStorage = 'cornotes:home-marine:v1';
export const homeMarineChoice = (id: unknown) => homeMarineOptions.find(option => option.id === id);
export const homeMarineHoldMs = 480;
