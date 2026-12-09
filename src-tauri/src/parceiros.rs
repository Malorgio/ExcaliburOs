//! Cadastro único de parceiros do Camelot (decisão #149, escolhido por Felipe em 2026-12-08).
//!
//! `op_parties` é o cadastro mestre: nome, CPF/CNPJ, e-mail e telefone vivem lá, e cada parceiro pode ser cliente,
//! fornecedor, os dois ou nenhum (`client`, `supplier`; `kind` fica só por compatibilidade e acompanha os papéis).
//! Toda conta do CRM (`hub_accounts.op_party`) aponta para um parceiro; editar a conta ou o parceiro grava os campos
//! comuns nos dois. Mesmo CPF/CNPJ = mesmo parceiro: na abertura do banco os repetidos são juntados sozinhos, e uma
//! conta nova com documento já cadastrado se liga ao parceiro que existe. Nome igual não junta: aparece em Contatos ›
//! Possíveis duplicados e quem decide é o usuário (`juntar`). As tabelas antigas continuam; nada é apagado além do
//! parceiro repetido depois que tudo o que apontava para ele passou para o que fica.

use rusqlite::{params, Connection, OptionalExtension};

fn es<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}

/// Tabelas que apontam para `op_parties` (tabela, coluna). Usada só com estas constantes.
const REFS: &[(&str, &str)] = &[
    ("op_proposals", "client"),
    ("op_entries", "party"),
    ("op_purchases", "supplier"),
    ("op_invoices", "client"),
    ("op_sales", "client"),
    ("hub_accounts", "op_party"),
];

/// Colunas de papel (bancos de antes do #149 ganham na abertura; o papel vem do `kind` antigo).
pub fn colunas(c: &Connection) -> rusqlite::Result<()> {
    let names: Vec<String> = {
        let mut st = c.prepare("PRAGMA table_info(op_parties)")?;
        let r = st.query_map([], |r| r.get(1))?;
        r.collect::<rusqlite::Result<_>>()?
    };
    if !names.iter().any(|n| n == "client") {
        c.execute_batch(
            "ALTER TABLE op_parties ADD COLUMN client INTEGER NOT NULL DEFAULT 0;
             ALTER TABLE op_parties ADD COLUMN supplier INTEGER NOT NULL DEFAULT 0;
             UPDATE op_parties SET client=(kind='cliente'), supplier=(kind='fornecedor');",
        )?;
    }
    c.execute_batch("CREATE INDEX IF NOT EXISTS op_parties_doc ON op_parties(doc) WHERE doc<>'';")
}

/// Na abertura do banco, depois dos SCHEMAs: papéis, repetidos por documento e contas do CRM sem parceiro.
pub fn migrate(c: &Connection) -> rusqlite::Result<()> {
    colunas(c)?;
    let tx = c.unchecked_transaction()?;
    let repetidos: Vec<(i64, i64)> = {
        let mut st = tx.prepare(
            "SELECT (SELECT MIN(b.id) FROM op_parties b WHERE b.doc=a.doc), a.id FROM op_parties a
             WHERE a.doc<>'' AND a.id > (SELECT MIN(b.id) FROM op_parties b WHERE b.doc=a.doc) ORDER BY a.id",
        )?;
        let r = st.query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?;
        r.collect::<rusqlite::Result<_>>()?
    };
    for (fica, sai) in repetidos {
        mesclar(&tx, fica, sai)?;
    }
    let soltas: Vec<i64> = {
        let mut st = tx.prepare("SELECT a.id FROM hub_accounts a LEFT JOIN op_parties p ON p.id=a.op_party WHERE p.id IS NULL ORDER BY a.id")?;
        let r = st.query_map([], |r| r.get(0))?;
        r.collect::<rusqlite::Result<_>>()?
    };
    for a in soltas {
        vincular_conta(&tx, a)?;
    }
    tx.commit()
}

/// `kind` antigo acompanha os papéis (cliente vence fornecedor; sem papel = "contato").
fn acertar_kind(c: &Connection, id: i64) -> rusqlite::Result<()> {
    c.execute("UPDATE op_parties SET kind=CASE WHEN client THEN 'cliente' WHEN supplier THEN 'fornecedor' ELSE 'contato' END WHERE id=?1", [id])?;
    Ok(())
}

/// Liga a conta do CRM a um parceiro (o de mesmo CPF/CNPJ, ou um novo com os dados da conta) e devolve o id.
/// Conta "cliente" ou "fornecedor" dá esse papel ao parceiro; prospect, parceiro e outro não dão papel.
pub fn vincular_conta(c: &Connection, conta: i64) -> rusqlite::Result<i64> {
    struct Conta {
        name: String,
        kind: String,
        doc: String,
        email: String,
        phone: String,
        city: String,
        notes: String,
        atual: Option<i64>,
    }
    let Conta { name, kind, doc, email, phone, city, notes, atual } = c.query_row(
        "SELECT a.name, a.kind, a.doc, a.email, a.phone, a.city, a.notes, p.id FROM hub_accounts a LEFT JOIN op_parties p ON p.id=a.op_party WHERE a.id=?1",
        [conta],
        |r| Ok(Conta { name: r.get(0)?, kind: r.get(1)?, doc: r.get(2)?, email: r.get(3)?, phone: r.get(4)?, city: r.get(5)?, notes: r.get(6)?, atual: r.get(7)? }),
    )?;
    let p = match atual {
        Some(p) => p,
        None => {
            let mesmo_doc: Option<i64> = if doc.is_empty() {
                None
            } else {
                c.query_row("SELECT id FROM op_parties WHERE doc=?1 ORDER BY id LIMIT 1", [&doc], |r| r.get(0)).optional()?
            };
            match mesmo_doc {
                Some(p) => {
                    // parceiro que já existia: só completa o que estiver vazio, nos dois lados
                    c.execute(
                        "UPDATE op_parties SET email=CASE WHEN email='' THEN ?2 ELSE email END, phone=CASE WHEN phone='' THEN ?3 ELSE phone END,
                         address=CASE WHEN address='' THEN ?4 ELSE address END WHERE id=?1",
                        params![p, email, phone, city],
                    )?;
                    c.execute(
                        "UPDATE hub_accounts SET email=CASE WHEN email='' THEN (SELECT email FROM op_parties WHERE id=?2) ELSE email END,
                         phone=CASE WHEN phone='' THEN (SELECT phone FROM op_parties WHERE id=?2) ELSE phone END WHERE id=?1",
                        params![conta, p],
                    )?;
                    p
                }
                None => {
                    c.execute(
                        "INSERT INTO op_parties(kind,name,doc,email,phone,address,notes,ts,client,supplier) VALUES('contato',?1,?2,?3,?4,?5,?6,?7,0,0)",
                        params![name, doc, email, phone, city, notes, crate::state::now_secs() as i64],
                    )?;
                    c.last_insert_rowid()
                }
            }
        }
    };
    c.execute("UPDATE hub_accounts SET op_party=?2 WHERE id=?1", params![conta, p])?;
    match kind.as_str() {
        "cliente" => marcar(c, p, true, false)?,
        "fornecedor" => marcar(c, p, false, true)?,
        _ => acertar_kind(c, p)?,
    }
    Ok(p)
}

/// Acrescenta papéis (nunca tira).
pub fn marcar(c: &Connection, id: i64, cliente: bool, fornecedor: bool) -> rusqlite::Result<()> {
    c.execute("UPDATE op_parties SET client=client OR ?2, supplier=supplier OR ?3 WHERE id=?1", params![id, cliente, fornecedor])?;
    acertar_kind(c, id)
}

/// CPF/CNPJ que já é de outro parceiro: recusa, apontando quem é (a junção é decisão do usuário).
pub fn conferir_doc(c: &Connection, doc: &str, proprio: Option<i64>) -> Result<(), String> {
    if doc.is_empty() {
        return Ok(());
    }
    let outro: Option<String> = c
        .query_row("SELECT name FROM op_parties WHERE doc=?1 AND id<>?2 ORDER BY id LIMIT 1", params![doc, proprio.unwrap_or(0)], |r| r.get(0))
        .optional()
        .map_err(es)?;
    match outro {
        Some(n) => Err(format!("Esse CPF/CNPJ já está no cadastro de \"{n}\". Para juntar os dois, use Contatos › Possíveis duplicados.")),
        None => Ok(()),
    }
}

/// Conta editada no CRM: os campos comuns vão para o parceiro (que é criado ou ligado se faltar).
pub fn da_conta(c: &Connection, conta: i64) -> Result<i64, String> {
    let p = vincular_conta(c, conta).map_err(es)?;
    c.execute(
        "UPDATE op_parties SET name=a.name, doc=a.doc, email=a.email, phone=a.phone FROM (SELECT name, doc, email, phone FROM hub_accounts WHERE id=?1) a WHERE op_parties.id=?2",
        params![conta, p],
    )
    .map_err(es)?;
    Ok(p)
}

/// Parceiro editado (Vendas ou Contatos): os campos comuns vão para as contas do CRM ligadas a ele.
/// Devolve as contas tocadas (para atualizar a Agenda das atividades delas).
pub fn para_contas(c: &Connection, parte: i64) -> Result<Vec<i64>, String> {
    c.execute(
        "UPDATE hub_accounts SET name=p.name, doc=p.doc, email=p.email, phone=p.phone, updated=?2 FROM (SELECT name, doc, email, phone FROM op_parties WHERE id=?1) p WHERE hub_accounts.op_party=?1",
        params![parte, crate::state::now_secs() as i64],
    )
    .map_err(es)?;
    let mut st = c.prepare("SELECT id FROM hub_accounts WHERE op_party=?1").map_err(es)?;
    let r = st.query_map([parte], |r| r.get(0)).map_err(es)?;
    r.collect::<rusqlite::Result<_>>().map_err(es)
}

/// Junta `sai` em `fica`: tudo o que apontava para `sai` passa a `fica`; papéis somam; campos vazios de `fica` são
/// completados com os de `sai`; observações se juntam. Depois `sai` é apagado.
fn mesclar(c: &Connection, fica: i64, sai: i64) -> rusqlite::Result<()> {
    for (t, col) in REFS {
        c.execute(&format!("UPDATE {t} SET {col}=?1 WHERE {col}=?2"), params![fica, sai])?;
    }
    c.execute(
        "UPDATE op_parties SET client=op_parties.client OR s.client, supplier=op_parties.supplier OR s.supplier,
           doc=CASE WHEN op_parties.doc='' THEN s.doc ELSE op_parties.doc END,
           email=CASE WHEN op_parties.email='' THEN s.email ELSE op_parties.email END,
           phone=CASE WHEN op_parties.phone='' THEN s.phone ELSE op_parties.phone END,
           address=CASE WHEN op_parties.address='' THEN s.address ELSE op_parties.address END,
           notes=CASE WHEN s.notes='' OR s.notes=op_parties.notes THEN op_parties.notes WHEN op_parties.notes='' THEN s.notes ELSE op_parties.notes || char(10) || s.notes END
         FROM (SELECT client, supplier, doc, email, phone, address, notes FROM op_parties WHERE id=?2) s WHERE op_parties.id=?1",
        params![fica, sai],
    )?;
    c.execute("DELETE FROM op_parties WHERE id=?1", [sai])?;
    acertar_kind(c, fica)
}

/// Junção pedida pelo usuário (Contatos › Possíveis duplicados). Documentos diferentes não se juntam.
pub fn juntar(c: &Connection, fica: i64, sai: i64) -> Result<(), String> {
    if fica == sai {
        return Err("Escolha dois cadastros diferentes.".into());
    }
    let doc = |id: i64| -> Result<Option<String>, String> { c.query_row("SELECT doc FROM op_parties WHERE id=?1", [id], |r| r.get(0)).optional().map_err(es) };
    let (a, b) = (doc(fica)?.ok_or("Cadastro não encontrado.")?, doc(sai)?.ok_or("Cadastro não encontrado.")?);
    if !a.is_empty() && !b.is_empty() && a != b {
        return Err("Os dois têm CPF/CNPJ diferentes: não são o mesmo parceiro.".into());
    }
    let tx = c.unchecked_transaction().map_err(es)?;
    mesclar(&tx, fica, sai).map_err(es)?;
    para_contas(&tx, fica)?;
    tx.commit().map_err(es)
}

/// Exclusão pelo cadastro de Vendas: o parceiro que é conta do CRM sai pela conta (senão a conta ficaria sem par).
pub fn pode_excluir(c: &Connection, id: i64) -> Result<(), String> {
    let conta: Option<String> = c.query_row("SELECT name FROM hub_accounts WHERE op_party=?1 LIMIT 1", [id], |r| r.get(0)).optional().map_err(es)?;
    match conta {
        Some(n) => Err(format!("Este cadastro é a conta \"{n}\" do CRM. Exclua pela conta, em CRM › Contas.")),
        None => Ok(()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn banco() -> Connection {
        let c = Connection::open_in_memory().unwrap();
        c.execute_batch("PRAGMA foreign_keys=ON;").unwrap();
        c.execute_batch(crate::operador::SCHEMA).unwrap();
        c.execute_batch(crate::estoque::SCHEMA).unwrap();
        c.execute_batch(crate::faturamento::SCHEMA).unwrap();
        c.execute_batch(crate::pdv::SCHEMA).unwrap();
        c.execute_batch(crate::agenda::SCHEMA).unwrap();
        c.execute_batch(crate::hub::SCHEMA).unwrap();
        c
    }

    fn parte(c: &Connection, id: i64) -> (String, String, String, String, bool, bool) {
        c.query_row("SELECT kind, name, doc, email, client, supplier FROM op_parties WHERE id=?1", [id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?)))
            .unwrap()
    }

    #[test]
    fn migracao_junta_por_documento_e_liga_as_contas() {
        let c = banco();
        // banco de antes do #149: sem colunas de papel; o mesmo CNPJ como cliente e como fornecedor
        c.execute_batch(
            "INSERT INTO op_parties(id,kind,name,doc,email,phone,address,notes,ts) VALUES
               (1,'cliente','ACME','11222333000181','','11 9999','','paga em dia',0),
               (2,'fornecedor','Acme Ltda','11222333000181','compras@acme.com','','Rua A','',0),
               (3,'cliente','Padaria','','','','','',0);
             INSERT INTO op_proposals(number,client,title,created) VALUES('2026-001',2,'x',0);
             INSERT INTO op_entries(kind,party,description,amount,due,ts) VALUES('pagar',2,'boleto',100,'2026-12-01',0);
             INSERT INTO hub_accounts(id,name,kind,doc,email,created,updated) VALUES(10,'ACME','cliente','11222333000181','',0,0),
               (11,'Loja Nova','prospect','','loja@x.com',0,0), (12,'Ferro Forte','fornecedor','52998224725','',0,0);",
        )
        .unwrap();
        migrate(&c).unwrap();
        migrate(&c).unwrap(); // idempotente
        let n: i64 = c.query_row("SELECT COUNT(*) FROM op_parties", [], |r| r.get(0)).unwrap();
        assert_eq!(n, 4, "1 e 2 viram um; Loja Nova e Ferro Forte ganham parceiro");
        let (kind, name, _, email, cli, forn) = parte(&c, 1);
        assert_eq!((kind.as_str(), name.as_str(), email.as_str(), cli, forn), ("cliente", "ACME", "compras@acme.com", true, true));
        let (prop, lanc): (i64, i64) = c.query_row("SELECT (SELECT client FROM op_proposals), (SELECT party FROM op_entries)", [], |r| Ok((r.get(0)?, r.get(1)?))).unwrap();
        assert_eq!((prop, lanc), (1, 1), "referências passam para quem fica");
        let ligada = |a: i64| -> i64 { c.query_row("SELECT op_party FROM hub_accounts WHERE id=?1", [a], |r| r.get(0)).unwrap() };
        assert_eq!(ligada(10), 1, "conta com o mesmo CNPJ liga no parceiro que existe");
        let (k, _, _, e, cli, forn) = parte(&c, ligada(11));
        assert_eq!((k.as_str(), e.as_str(), cli, forn), ("contato", "loja@x.com", false, false), "prospect não vira cliente");
        assert!(parte(&c, ligada(12)).5, "conta fornecedor dá o papel");
    }

    #[test]
    fn edicao_dos_dois_lados_e_juntar() {
        let c = banco();
        colunas(&c).unwrap();
        c.execute_batch("INSERT INTO hub_accounts(id,name,kind,created,updated) VALUES(1,'Bar do Zé','cliente',0,0);").unwrap();
        let p = da_conta(&c, 1).unwrap();
        c.execute("UPDATE op_parties SET name='Bar do Zé Ltda', email='ze@bar.com' WHERE id=?1", [p]).unwrap();
        assert_eq!(para_contas(&c, p).unwrap(), vec![1]);
        let (nome, email): (String, String) = c.query_row("SELECT name, email FROM hub_accounts WHERE id=1", [], |r| Ok((r.get(0)?, r.get(1)?))).unwrap();
        assert_eq!((nome.as_str(), email.as_str()), ("Bar do Zé Ltda", "ze@bar.com"));
        // outro cadastro do mesmo bar, feito em Vendas, com CNPJ
        c.execute("INSERT INTO op_parties(kind,name,doc,email,phone,address,notes,ts,client,supplier) VALUES('fornecedor','BAR DO ZE','11222333000181','','','','',0,0,1)", []).unwrap();
        let q = c.last_insert_rowid();
        assert!(conferir_doc(&c, "11222333000181", Some(p)).unwrap_err().contains("BAR DO ZE"));
        assert!(conferir_doc(&c, "11222333000181", Some(q)).is_ok());
        assert!(pode_excluir(&c, p).unwrap_err().contains("Bar do Zé Ltda"));
        juntar(&c, p, q).unwrap();
        let (k, _, doc, _, cli, forn) = parte(&c, p);
        assert_eq!((k.as_str(), doc.as_str(), cli, forn), ("cliente", "11222333000181", true, true));
        let doc_conta: String = c.query_row("SELECT doc FROM hub_accounts WHERE id=1", [], |r| r.get(0)).unwrap();
        assert_eq!(doc_conta, "11222333000181", "a conta recebe o documento");
        c.execute("INSERT INTO op_parties(kind,name,doc,ts) VALUES('cliente','Outro','52998224725',0)", []).unwrap();
        assert!(juntar(&c, p, c.last_insert_rowid()).unwrap_err().contains("diferentes"));
        assert!(juntar(&c, p, p).is_err());
    }
}
