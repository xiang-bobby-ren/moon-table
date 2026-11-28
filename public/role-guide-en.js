// English text for the same cards and house rules as the Chinese guide.
(() => {
  const good = {
    camp: 'Village team',
    win: 'Eliminate every Werewolf. You still win with the village if you were eliminated earlier.',
  };
  const village = {
    camp: 'Village team',
    win: 'If your final card is on the village team, you win when any Werewolf is eliminated. If all the Werewolves are in the center, nobody may be eliminated.',
  };
  const classic = [
    {
      role: 'wolf', name: 'Werewolf', camp: 'Werewolf team',
      ability: 'Each night, use the preset signals to coordinate with the other wolves, then vote on a target. You may target yourself or change your vote before the night action closes.',
      tip: 'Only the wolves see these signals and votes. A unique top target is attacked. A tie or an all-abstain vote means no attack.',
      win: 'Keep at least one Werewolf alive and eliminate either all Villagers or all village power roles.',
    },
    {
      role: 'seer', name: 'Seer', ...good,
      ability: 'Each night, check one other living player. Your private notes show whether they are on the village or Werewolf team.',
      tip: 'You learn their team. When sharing a result, give the night, seat number and team you saw.',
    },
    {
      role: 'witch', name: 'Witch', ...good,
      ability: 'You have one antidote and one poison for the whole game. After the wolves act, use at most one potion. Save another player who was attacked or poison any other living player.',
      tip: 'You see the target only while you hold the antidote. If the Guard protects the same target you save, that player is still eliminated.',
    },
    {
      role: 'hunter', name: 'Hunter', ...good,
      ability: 'If attacked by wolves or voted out, you may shoot one living player when confirming your elimination. You may also pass.',
      tip: 'Poison prevents you from shooting. If you fire, the public log names both seats.',
    },
    {
      role: 'guard', name: 'Guard', ...good,
      ability: 'Each night, protect one living player from the wolf attack. You can protect yourself or pass. Choose a different target on consecutive nights.',
      tip: 'Protection only stops a wolf attack. If the Witch also saves the same target, the two protections cancel out.',
    },
    {
      role: 'villager', name: 'Villager', ...good,
      ability: 'Wait for morning. Speak when your turn comes, then vote to exile the player you suspect.',
      tip: 'Use the public log to check votes and eliminations. Refer to seat numbers so everyone can follow your reasoning.',
    },
  ];
  const oneNight = [
    {
      role: 'wolf', name: 'Werewolf', camp: 'Werewolf team',
      ability: 'Your private notes identify the other starting Werewolves. If you are the only wolf to wake up, you may look at one center card.',
      tip: 'A single daytime vote decides eliminations. Track swaps during the discussion because the wolves you saw were the starting wolves.',
      win: 'Your final card decides your team. The Werewolf team wins if there is a Werewolf in play and every seated Werewolf survives.',
    },
    {
      role: 'seer', name: 'Seer', ...village,
      ability: 'Look at one other player’s card or two different center cards. Your private notes show what you saw at dawn.',
      tip: 'You look before the Robber and Troublemaker swap cards. Give seat or center numbers to help the table trace later moves.',
    },
    {
      role: 'robber', name: 'Robber', ...village,
      ability: 'You may trade cards with another player, then privately look at the card you took.',
      tip: 'You only perform your starting Robber action. The Troublemaker acts later and may move your new card again.',
    },
    {
      role: 'troublemaker', name: 'Troublemaker', ...village,
      ability: 'You may swap two other players’ cards without looking at either one. You know which two seats you chose.',
      tip: 'You act after the Robber and before the Drunk. During discussion, give both seat numbers so players can trace their final cards.',
    },
    {
      role: 'drunk', name: 'Drunk', ...village,
      ability: 'Trade your card with one center card without looking. If time runs out, you automatically trade with center card 1.',
      tip: 'Your notes record the center card number. Ask whether the Seer or a lone Werewolf saw that card.',
    },
    {
      role: 'insomniac', name: 'Insomniac', ...village,
      ability: 'Confirm your night action. After all swaps, your private notes tell you the final card at your seat.',
      tip: 'You wake last. If you see a Werewolf card, your goal is now to keep every Werewolf alive.',
    },
    {
      role: 'minion', name: 'Minion', camp: 'Werewolf team',
      ability: 'Your private notes identify the starting Werewolves. The Werewolves do not learn which seat is the Minion.',
      tip: 'If a Werewolf is in play at the end, drawing votes onto yourself can help. You can be eliminated and still win.',
      win: 'If a final Werewolf is seated, keep every Werewolf alive. If none are seated, the Minion wins alone if anyone other than the Minion is eliminated.',
    },
    {
      role: 'mason', name: 'Mason', ...village,
      ability: 'Check your private notes to identify the other starting Mason. If you wake alone, the other Mason card is in the center.',
      tip: 'You can corroborate each other’s starting cards during discussion. Either card could have moved later.',
    },
    {
      role: 'villager', name: 'Villager', ...village,
      ability: 'Look at your starting card and confirm. During the day, use the table’s sightings and swaps to decide your vote.',
      tip: 'Ask who moved a card at your seat. You started as a Villager, but you may hold a different final card.',
    },
  ];
  for (const list of [classic, oneNight]) {
    list.forEach(Object.freeze);
    Object.freeze(list);
  }
  window.moonEnglishRoles = Object.freeze({ classic, oneNight });
})();
