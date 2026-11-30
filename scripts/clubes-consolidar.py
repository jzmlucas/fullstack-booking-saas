#!/usr/bin/env python3
"""Auditoria e montagem NÃO DESTRUTIVA dos patches FolhaAgenda. Python 3 stdlib."""
import argparse, collections, hashlib, json, pathlib, re, shutil, sys, zipfile

def inspect(archives):
    versions=collections.defaultdict(list); problems=[]; seen=set(); migrations=collections.defaultdict(list)
    for archive in archives:
        try:
            with zipfile.ZipFile(archive) as z:
                bad=z.testzip()
                if bad: problems.append(f'CRC inválido: {archive.name}:{bad}')
                for item in z.infolist():
                    if item.is_dir(): continue
                    path=pathlib.PurePosixPath(item.filename)
                    if path.is_absolute() or '..' in path.parts or not path.parts or path.parts[0]!='folhaagenda':
                        problems.append(f'Caminho inseguro/inválido: {archive.name}:{item.filename}'); continue
                    rel='/'.join(path.parts[1:]); data=z.read(item)
                    digest=hashlib.sha256(data).hexdigest()
                    versions[rel].append({'archive':archive.name,'sha256':digest,'bytes':len(data)})
                    if rel.startswith('db/migrations/') and rel.endswith('.sql'):
                        prefix=re.match(r'^(\d+)_',path.name)
                        if prefix: migrations[prefix.group(1)].append((rel,digest,archive.name))
        except (OSError,zipfile.BadZipFile) as e: problems.append(f'Falha no ZIP {archive.name}: {e}')
    conflicts={k:v for k,v in versions.items() if len({x['sha256'] for x in v})>1}
    duplicate_migrations={k:v for k,v in migrations.items() if len({(p,h) for p,h,_ in v})>1}
    return {'archives':[p.name for p in archives],'files':len(versions),'conflicts':conflicts,'duplicate_migration_numbers':duplicate_migrations,'problems':problems,'versions':dict(versions)}

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--patches',type=pathlib.Path,required=True,help='Pasta com ZIPs das partes 1–34')
    p.add_argument('--base',type=pathlib.Path,help='Diretório do projeto original')
    p.add_argument('--output',type=pathlib.Path,default=pathlib.Path('clubes-consolidacao.json'))
    p.add_argument('--assemble',type=pathlib.Path,help='Montar cópia de teste SEM sobrescrever origem')
    p.add_argument('--allow-conflicts',action='store_true',help='Aplicar patches sequencialmente apesar de conflitos; apenas em cópia')
    args=p.parse_args()
    archives=sorted((x for x in args.patches.glob('folhaagenda-clubes-*.zip') if re.search(r'folhaagenda-clubes-partes?\d+',x.name)),key=lambda x:(int(re.search(r'partes?(\d+)',x.name).group(1)),x.name))
    if not archives: p.error('Nenhum ZIP folhaagenda-clubes-*.zip encontrado')
    result=inspect(archives)
    result['warning']='Conflitos indicam arquivos substituídos por versões posteriores; requerem revisão manual. Nenhuma migração aplicada.'
    args.output.parent.mkdir(parents=True,exist_ok=True)
    args.output.write_text(json.dumps(result,indent=2,ensure_ascii=False)+'\n',encoding='utf8')
    print(f"ZIPs: {len(archives)} | Arquivos: {result['files']} | Conflitos: {len(result['conflicts'])} | Problemas: {len(result['problems'])}")
    print(f'Relatório: {args.output}')
    if args.assemble:
        if not args.base or not args.base.is_dir(): p.error('--assemble exige --base apontando para projeto extraído')
        if args.assemble.exists(): p.error('Diretório de destino já existe; não será sobrescrito')
        if (result['conflicts'] or result['duplicate_migration_numbers']) and not args.allow_conflicts:
            print('Montagem bloqueada: conflitos encontrados. Revise o JSON antes de --allow-conflicts.',file=sys.stderr); return 2
        if result['problems']: print('Montagem bloqueada: ZIP inválido.',file=sys.stderr); return 2
        shutil.copytree(args.base,args.assemble,symlinks=True)
        for archive in archives:
            with zipfile.ZipFile(archive) as z:
                for item in z.infolist():
                    if item.is_dir(): continue
                    path=pathlib.PurePosixPath(item.filename)
                    if path.parts[0]!='folhaagenda' or '..' in path.parts: continue
                    target=args.assemble.joinpath(*path.parts[1:]); target.parent.mkdir(parents=True,exist_ok=True)
                    # Não segue links para fora do destino.
                    if target.is_symlink(): raise RuntimeError(f'Destino é symlink: {target}')
                    target.write_bytes(z.read(item))
        print(f'Cópia de teste montada: {args.assemble}')
    return 1 if result['problems'] or result['duplicate_migration_numbers'] else 0
if __name__=='__main__': sys.exit(main())
