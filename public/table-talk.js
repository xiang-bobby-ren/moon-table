// Everyone sees the same phrases. They are examples to say aloud at the table.
(() => {
  const common = [
    ['你指的是几号？', 'Which seat do you mean?'],
    ['请再说一遍，慢一点。', 'Could you say that again more slowly?'],
    ['我怀疑 ___ 号，因为……', 'I suspect seat ___ because…'],
    ['我准备投 ___ 号。', 'I plan to vote for seat ___.'],
  ];
  const byMode = {
    classic: [
      ['你是哪一夜查的？查了几号？', 'Which night did you check, and which seat?'],
      ['昨天 ___ 号投给了 ___ 号。', 'Yesterday, seat ___ voted for seat ___.'],
    ],
    oneNight: [
      ['昨晚谁动过我这个座位的牌？', 'Who moved the card at my seat last night?'],
      ['我看过中央 ___ 号牌。', 'I saw center card ___.'],
    ],
  };
  window.moonTableTalk = function (mode, lang) {
    const english = lang === 'en';
    const pairs = [...common, ...(byMode[mode] || [])];
    const lines = pairs.map(([zh, en]) => {
      const first = english ? '<b lang="en">' + en : '<b lang="zh-CN">' + zh;
      const second = english ? '<span lang="zh-CN">' + zh : '<span lang="en">' + en;
      return '<li>' + first + '</b>' + second + '</span></li>';
    });
    return '<details class="fold table-talk" data-event="table-talk"><summary>' +
      (english ? 'Bilingual table talk · 中英对照' : '中英发言速查 · Table talk') +
      '</summary><ul>' + lines.join('') + '</ul></details>';
  };
})();
