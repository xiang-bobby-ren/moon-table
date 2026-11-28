// Shared reference text for the table's rulebooks and private role cards.
(() => {
  const good = {
    camp: '好人阵营',
    win: '让所有狼人出局。自己即使先出局，也随好人阵营获胜。',
  };
  const village = {
    camp: '村庄阵营',
    win: '若你最终属于村庄阵营，有一名狼人出局就赢。如果所有狼牌都在中央，需要全桌无人出局。',
  };
  const catalog = {
    classic: [
      {
        role: 'wolf', name: '狼人', camp: '狼人阵营',
        ability: '每夜用预设暗号与狼队商量，再投刀票选一人。可以自刀，结算前可以改票。',
        tip: '只有狼队能看见暗号和刀票。得票唯一最高的人中刀，最高票并列或全员弃刀时无人中刀。',
        win: '至少留下一名狼人，并让平民全部出局，或让神职全部出局。',
      },
      {
        role: 'seer', name: '预言家', ...good,
        ability: '每夜可查一名其他存活玩家。提交后，在自己的私密记录里看对方属于好人还是狼人。',
        tip: '查验只显示阵营。白天报验人时，说明哪一夜查了几号、查到什么结果。',
      },
      {
        role: 'witch', name: '女巫', ...good,
        ability: '全局有一瓶解药和一瓶毒药。每夜狼队行动后，最多用一瓶。解药能救当晚中刀的其他玩家，毒药可选除自己外的一名存活玩家。',
        tip: '有解药时才能看到刀口。若同一人既被守卫守护又被你救起，仍会出局。',
      },
      {
        role: 'hunter', name: '猎人', ...good,
        ability: '被狼刀或被放逐后，可在出局确认环节开枪，选一名存活玩家一同出局，也可放弃。',
        tip: '中毒出局时只能确认出局。若开枪，你和目标的座号会记入公开战报。',
      },
      {
        role: 'guard', name: '守卫', ...good,
        ability: '每夜可守护一名存活玩家免受狼刀，可以选自己，也可以跳过。连续两夜须换目标。',
        tip: '守护只能挡狼刀。若女巫同夜用解药救了你守的刀口，两种保护会抵消。',
      },
      {
        role: 'villager', name: '平民', ...good,
        ability: '夜里等待天亮。白天轮到你时发言，再把放逐票投给你怀疑的玩家。',
        tip: '打开战报核对谁投了谁、谁已出局。说清座号和你看到的矛盾，别人就能一起核对。',
      },
    ],
    oneNight: [
      {
        role: 'wolf', name: '狼人', camp: '狼人阵营',
        ability: '夜里看私密记录认起手狼队友。如果只有你一名狼人睁眼，可查看一张中央牌。',
        tip: '一夜狼在白天投票决定谁出局。你认到的队友是起手狼人，讨论时还要追踪换牌。',
        win: '按最终身份判定。座位上的狼人全部存活，狼队就赢。',
      },
      {
        role: 'seer', name: '预言家', ...village,
        ability: '夜里可查看另一人的一张身份牌，也可改选两张不同的中央牌。天亮后看私密记录。',
        tip: '你在强盗和捣蛋鬼换牌前查验。说出你看过的座号或中央牌编号，方便大家追查牌的去向。',
      },
      {
        role: 'robber', name: '强盗', ...village,
        ability: '夜里可和另一名玩家换牌，并私下看一眼刚换到的牌。',
        tip: '你只执行起手强盗的行动。捣蛋鬼在你之后换牌，所以你刚看到的牌仍可能被调走。',
      },
      {
        role: 'troublemaker', name: '捣蛋鬼', ...village,
        ability: '夜里可选自己以外的两名玩家，互换他们的牌。你只知道两个座号。',
        tip: '你在强盗之后、酒鬼之前行动。白天报出交换的两个座号，大家就能跟着线索推回最终身份。',
      },
      {
        role: 'drunk', name: '酒鬼', ...village,
        ability: '夜里必须用自己座位上的牌与一张中央牌盲换。超时会自动与中央 1 号牌交换。',
        tip: '私密记录只记下中央牌编号。白天可以问预言家或独狼是否看过那张牌。',
      },
      {
        role: 'insomniac', name: '失眠者', ...village,
        ability: '夜里确认看牌即可。所有换牌结束后，在私密记录里查看自己座位的最终身份。',
        tip: '你最后醒来。如果夜末看到的是狼牌，白天就要帮狼队保住所有狼人。',
      },
      {
        role: 'minion', name: '爪牙', camp: '狼人阵营',
        ability: '夜里在私密记录中认出起手狼人的座号。狼人互认时看不到爪牙的座号。',
        tip: '若最终有狼，你可以替狼人吸引选票。自己出局也可能跟着狼队赢。',
        win: '看最终身份。有狼时保住所有狼人。若座位上没有狼人，只要有爪牙以外的人出局，爪牙便独胜。',
      },
      {
        role: 'mason', name: '共济会成员', ...village,
        ability: '夜里看私密记录，认出另一名起手共济会成员。若只有你睁眼，另一张共济会牌在中央。',
        tip: '白天可与对方核对起手身份。两人的牌仍可能在夜里被换走。',
      },
      {
        role: 'villager', name: '平民', ...village,
        ability: '看完起手牌，点「已看牌，准备好了」。白天结合大家的查牌和换牌线索投票。',
        tip: '先问谁动过你的座位。你起手是平民，最终可能拿着另一张牌。',
      },
    ],
  };
  const empty = Object.freeze([]);
  for (const entries of Object.values(catalog)) {
    entries.forEach(Object.freeze);
    Object.freeze(entries);
  }
  function list(mode, lang = 'zh') {
    const cards = lang === 'en' ? window.moonEnglishRoles : catalog;
    return cards && Object.hasOwn(cards, mode) ? cards[mode] : empty;
  }
  window.moonRoleGuide = Object.freeze({
    list,
    get(mode, role, lang) {
      return list(mode, lang).find((entry) => entry.role === role) || null;
    },
  });
})();
