// Contract checks for policy behavior. No database required.
import assert from 'node:assert/strict';
const decide = ({reason, start, now, mode='return_before_deadline', deadline=24, noShow='consume'}) => {
 if (reason==='no_show') return noShow==='return'?'release':'consume';
 if(mode==='always_return')return 'release'; if(mode==='never_return')return 'consume';
 return start-now>=deadline*3600000?'release':'consume';
};
const now=Date.parse('2026-10-09T12:00:00Z');
assert.equal(decide({reason:'cancelled',start:now+25*3600000,now}),'release');
assert.equal(decide({reason:'cancelled',start:now+23*3600000,now}),'consume');
assert.equal(decide({reason:'no_show',start:now,now}),'consume');
assert.equal(decide({reason:'no_show',start:now,now,noShow:'return'}),'release');
console.log('Policy contract examples passed');
