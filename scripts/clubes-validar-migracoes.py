#!/usr/bin/env python3
"""Verifica sequência e repetição de números de migrations; não executa SQL."""
import collections, pathlib, re, sys
root=pathlib.Path(sys.argv[1] if len(sys.argv)>1 else 'db/migrations')
if not root.is_dir():sys.exit(f'Pasta não encontrada: {root}')
by_number=collections.defaultdict(list)
for file in root.glob('*.sql'):
    match=re.match(r'(\d+)_',file.name)
    if match:by_number[int(match.group(1))].append(file.name)
# Exception for immutable legacy history. Do not renumber already applied files.
legacy={'045_club_family_members.sql','045_club_member_portal.sql'}
errors={n:files for n,files in by_number.items() if len(files)>1 and not (n==45 and set(files)==legacy)}
portal_a=root/'045_club_member_portal.sql'
portal_b=root/'046_club_member_portal.sql'
if not portal_a.is_file() or not portal_b.is_file() or portal_a.read_bytes()!=portal_b.read_bytes():
    print('ERRO: aliases históricos 045/046 do portal não são idênticos')
    sys.exit(1)
if set(by_number.get(45,[]))==legacy:
    print('EXCEÇÃO HISTÓRICA: 045 family + portal (nomes preservados)')
print('Migrações:',len(by_number),'| Maior número:',max(by_number,default=0))
for n,files in sorted(errors.items()):print('DUPLICADO:',n,files)
if errors:sys.exit(1)
