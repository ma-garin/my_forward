import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { ingestNotifications, loadInbox, acceptDraft, dismissDraft, draftDefaults } from './inbox'
import { CARD_LIST, DEFAULT_CARD_LIST, getDataVersion, loadVar, saveCards, saveVar } from './ccStorage'
import { todayStr } from './date'
import { parseCardNotification } from './parseCardNotification'
import { SaveFailedError } from './storage'

// 中身は本物のまま、何回読み取ったかだけ数える
vi.mock('./parseCardNotification', async (original) => {
  const real = await original()
  return { ...real, parseCardNotification: vi.fn(real.parseCardNotification) }
})

beforeEach(() => {
  localStorage.clear()
  saveCards(DEFAULT_CARD_LIST)
})

const at = (h, m) => new Date(2026, 7, 14, h, m).getTime()

const vpass = (amount, payee, hh, mm) => ({
  packageName: 'jp.co.smbc.vpass',
  postTime: at(hh, mm),
  title: 'ご利用のお知らせ',
  text: `◇ご利用カード：三井住友ゴールドＶＩＳＡ（ＮＬ）\u3000◇日時：2026/08/14 ${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}\u3000◇利用先：${payee}\u3000◇金額：${amount.toLocaleString()}円`,
})

const gpay = (amount, hh, mm, card = 'JCB GOLD(ORIGINAL SERIES)') => ({
  packageName: 'com.google.android.apps.walletnfcrel',
  postTime: at(hh, mm),
  title: 'Google Pay',
  text: `${card} ••1004 で ¥${amount.toLocaleString()}`,
})

const mail = () => ({
  packageName: 'jp.co.yahoo.android.ymail',
  postTime: at(12, 14),
  title: 'JCB Webmaster',
  text: 'JCBカード／ショッピングご利用のお知らせ',
})

describe('通知の取り込み', () => {
  it('金額のある通知だけ下書きになる', () => {
    const { added, inbox } = ingestNotifications([vpass(1320, 'スシロー', 12, 12), mail()])
    expect(added).toBe(1)
    expect(inbox[0]).toMatchObject({ cardId: 'smbc', amount: 1320, payee: 'スシロー' })
  })

  it('同じ買い物の二重通知はまとめる', () => {
    // Google ウォレットと Vpass が同じ決済で鳴る（3 分差）
    const { added } = ingestNotifications([
      vpass(2990, 'ユニクロ', 10, 54),
      gpay(2990, 10, 57, '三井住友ゴールドVISA(NL)'),
    ])
    expect(added).toBe(1)
  })

  it('二重通知のうち、店名が入っている方を残す', () => {
    // 店名を持たない Google ウォレットが先に処理されても、Vpass の店名で埋まる
    const { inbox } = ingestNotifications([
      gpay(2990, 10, 57, '三井住友ゴールドVISA(NL)'),
      vpass(2990, 'ユニクロ', 10, 54),
    ])
    expect(inbox).toHaveLength(1)
    expect(inbox[0].payee).toBe('ユニクロ')
  })

  it.each([['通知が先', 0], ['通知が後', 1]])('二重通知のうち、文面の利用日時を持っている方に合わせる（%s）', (_name, order) => {
    // 23:50 の買い物。Google ウォレットは日付をまたいだ 0:02 に鳴るので、
    // 届いた時刻のままだと 8/15 の支出になり、請求月までずれることがある。
    // どちらを先に処理しても、文面から読めた利用日時が残る
    const wallet = { ...gpay(1840, 0, 2), postTime: new Date(2026, 7, 15, 0, 2).getTime() }
    const myjcb = {
      packageName: 'jp.co.jcb.my',
      postTime: new Date(2026, 7, 15, 0, 4).getTime(),
      title: 'ショッピングご利用のお知らせ',
      text: '【カード名称】　ＪＣＢゴールド\u3000【利用日時】　2026/08/14 23:50'
        + '\u3000【利用金額】　1,840円\u3000【利用先】　カイテンズシミサキ',
    }
    const { inbox } = ingestNotifications(order ? [myjcb, wallet] : [wallet, myjcb])
    expect(inbox).toHaveLength(1)
    expect(inbox[0]).toMatchObject({ date: '2026-08-14', payee: 'カイテンズシミサキ' })
  })

  it('同じ金額でも時間が離れていれば別の買い物として残す', () => {
    const { added } = ingestNotifications([vpass(500, 'コンビニ', 9, 0), vpass(500, 'コンビニ', 18, 0)])
    expect(added).toBe(2)
  })

  it('開き直しても同じ下書きが増えない', () => {
    const records = [vpass(1320, 'スシロー', 12, 12)]
    ingestNotifications(records)
    const second = ingestNotifications(records)
    expect(second.added).toBe(0)
    expect(loadInbox()).toHaveLength(1)
  })

  it('一度さばいた通知は復活しない', () => {
    const records = [vpass(1320, 'スシロー', 12, 12)]
    ingestNotifications(records)
    dismissDraft(loadInbox()[0].id)
    ingestNotifications(records)
    expect(loadInbox()).toHaveLength(0)
  })
})

describe('承認', () => {
  it('カードの請求月に変動費として入る', () => {
    // VISA は月末締め → 8/14 の利用は 2026-08 請求
    ingestNotifications([vpass(2990, 'ユニクロ', 10, 54)])
    const res = acceptDraft(loadInbox()[0].id, { category: '衣類' })
    expect(res.ym).toBe('2026-08')
    expect(loadVar('smbc', '2026-08')).toHaveLength(1)
    expect(loadVar('smbc', '2026-08')[0]).toMatchObject({
      payee: 'ユニクロ', amount: 2990, category: '衣類', spendType: '消費', date: '2026-08-14',
    })
  })

  it('JCB は締め日（15日）に従って前月請求になる', () => {
    // 8/14 は 15 日締めの内側なので 2026-07 請求
    ingestNotifications([gpay(740, 12, 0)])
    const res = acceptDraft(loadInbox()[0].id)
    expect(res.cardId).toBe('jcb')
    expect(res.ym).toBe('2026-07')
    expect(loadVar('jcb', '2026-07')).toHaveLength(1)
  })

  it('画面で直した内容が優先される', () => {
    ingestNotifications([vpass(1320, 'スシロー', 12, 12)])
    acceptDraft(loadInbox()[0].id, { name: '昼食', amount: 1300, spendType: '浪費' })
    expect(loadVar('smbc', '2026-08')[0]).toMatchObject({ name: '昼食', amount: 1300, spendType: '浪費' })
  })

  it('先に登録した支出より古い日付でも、日付の順に入る', () => {
    ingestNotifications([vpass(2990, 'ユニクロ', 10, 54)])
    localStorage.setItem('cc_var_smbc_2026-08', JSON.stringify([
      { id: 'later', name: '後', amount: 100, category: 'その他', spendType: '消費', date: '2026-08-20' },
    ]))
    acceptDraft(loadInbox()[0].id)
    expect(loadVar('smbc', '2026-08').map((x) => x.date)).toEqual(['2026-08-14', '2026-08-20'])
  })

  it('承認したら受信箱から消える', () => {
    ingestNotifications([vpass(1320, 'スシロー', 12, 12)])
    acceptDraft(loadInbox()[0].id)
    expect(loadInbox()).toHaveLength(0)
  })
})

describe('振替（チャージ）の判定', () => {
  const suicaCharge = () => ingestNotifications([{
    packageName: 'jp.co.smbc.vpass',
    postTime: at(12, 0),
    text: '◇ご利用カード：三井住友ゴールドＶＩＳＡ ◇日時：2026/08/14 12:00 ◇利用先：モバイルSuica ◇金額：3,000円',
  }])

  it('モバイルSuica へのチャージは振替として登録する', () => {
    suicaCharge()
    const { item } = acceptDraft(loadInbox()[0].id)
    expect(item.transfer).toBe(true)
  })

  it('ふつうの買い物には付けない', () => {
    ingestNotifications([{
      packageName: 'jp.co.smbc.vpass',
      postTime: at(12, 0),
      text: '◇ご利用カード：三井住友ゴールドＶＩＳＡ ◇日時：2026/08/14 12:00 ◇利用先：ユニクロ ◇金額：2,990円',
    }])
    const { item } = acceptDraft(loadInbox()[0].id)
    expect(item.transfer).toBeUndefined()
  })

  it('画面で外せる', () => {
    suicaCharge()
    const { item } = acceptDraft(loadInbox()[0].id, { transfer: false })
    expect(item.transfer).toBeUndefined()
  })
})

describe('登録の確認', () => {
  it('同じ日・同じ金額・同じ支払い元の記録があれば、登録したうえで知らせる', () => {
    const typed = { id: 'typed', name: '服', payee: 'UNIQLO', amount: 2990, category: '衣類', spendType: '消費', date: '2026-08-14' }
    saveVar('smbc', '2026-08', [typed])
    ingestNotifications([vpass(2990, 'ユニクロ', 10, 54)])
    const res = acceptDraft(loadInbox()[0].id)
    expect(res.duplicate).toEqual(typed)
    expect(loadVar('smbc', '2026-08')).toHaveLength(2)
  })

  it('重なる記録が無ければ duplicate は null', () => {
    saveVar('jcb', '2026-07', [{ id: 'other', amount: 2990, date: '2026-08-14' }]) // 支払い元が違う
    ingestNotifications([vpass(2990, 'ユニクロ', 10, 54)])
    expect(acceptDraft(loadInbox()[0].id).duplicate).toBeNull()
  })

  it('返金として登録できる', () => {
    ingestNotifications([vpass(2990, 'ユニクロ', 10, 54)])
    acceptDraft(loadInbox()[0].id, { sign: 1 })
    expect(loadVar('smbc', '2026-08')[0].sign).toBe(1)
  })

  it('日付を消して保存しても、通知の日付の請求月に入る', () => {
    ingestNotifications([vpass(2990, 'ユニクロ', 10, 54)])
    expect(acceptDraft(loadInbox()[0].id, { date: '' }).ym).toBe('2026-08')
  })

  it('画面で振替を外したら（undefined で届いても）自動判定で戻さない', () => {
    ingestNotifications([vpass(3000, 'モバイルSuica', 12, 0)])
    const { item } = acceptDraft(loadInbox()[0].id, { transfer: undefined })
    expect(item.transfer).toBeUndefined()
  })

  it('分類を選んでいなければ、確認ダイアログと同じ初期値になる', () => {
    ingestNotifications([vpass(2990, 'ユニクロ', 10, 54)])
    const draft = loadInbox()[0]
    const { category } = draftDefaults(draft)
    expect(category).toBe('食費')
    expect(acceptDraft(draft.id).item.category).toBe(category)
  })

  it('前に同じ支払先で登録した分類を引き継ぐ', () => {
    const date = todayStr()
    saveVar('smbc', date.slice(0, 7), [
      { id: 'p', name: '普段着', payee: 'ユニクロ', amount: 1, category: '衣類', spendType: '浪費', date },
    ])
    expect(draftDefaults({ payee: 'ﾕﾆｸﾛ' })).toEqual({
      name: '普段着', category: '衣類', spendType: '浪費', transfer: false, recalled: true,
    })
  })

  it('項目名を省いた記録（カテゴリ名が入っている）からは、項目名を引き継がない', () => {
    const date = todayStr()
    saveVar('smbc', date.slice(0, 7), [{ id: 'p', name: '衣類', payee: 'ユニクロ', amount: 1, category: '衣類', date }])
    expect(draftDefaults({ payee: 'ユニクロ' }).name).toBe('')
  })
})

describe('保存できないとき', () => {
  // 指定したキーへの書き込みだけ失敗させる（容量不足）
  const failOn = (prefix) => {
    const real = Storage.prototype.setItem
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (key, value) {
      if (key.startsWith(prefix)) throw new DOMException('full', 'QuotaExceededError')
      return real.call(this, key, value)
    })
    vi.spyOn(console, 'warn').mockImplementation(() => {})
  }
  afterEach(() => vi.restoreAllMocks())

  it('変動費に書けなければ、下書きは残る', () => {
    ingestNotifications([vpass(2990, 'ユニクロ', 10, 54)])
    const before = loadInbox()
    failOn('cc_var_')
    expect(() => acceptDraft(before[0].id)).toThrow(SaveFailedError)
    expect(loadInbox()).toEqual(before)
  })

  it('下書きを消せなければ、変動費にも残さない（二重登録になる）', () => {
    ingestNotifications([vpass(2990, 'ユニクロ', 10, 54)])
    const before = loadInbox()
    failOn('cc_inbox_handled')
    expect(() => acceptDraft(before[0].id)).toThrow(SaveFailedError)
    expect(loadInbox()).toEqual(before)
    expect(loadVar('smbc', '2026-08')).toEqual([])
  })
})

describe('無視の取り消し', () => {
  it('元の位置に戻り、もう一度無視・登録できる', () => {
    ingestNotifications([vpass(500, 'A', 9, 0), vpass(600, 'B', 10, 0), vpass(700, 'C', 11, 0)])
    const before = loadInbox()
    const { undo } = dismissDraft(before[1].id)
    expect(loadInbox()).toHaveLength(2)
    undo()
    expect(loadInbox()).toEqual(before)
    expect(JSON.parse(localStorage.getItem('cc_inbox_handled'))).toEqual([])
  })
})

describe('読み直し', () => {
  it('何も変わっていなければ保存しない（版数が上がると全部のタブが作り直される）', () => {
    const records = [vpass(1320, 'スシロー', 12, 12), gpay(1320, 12, 14, '三井住友ゴールドVISA(NL)'), mail()]
    ingestNotifications(records)
    const version = getDataVersion()
    expect(ingestNotifications(records)).toMatchObject({ added: 0, changed: false })
    expect(getDataVersion()).toBe(version)
  })

  it('同じ記録を読み取り直さない', () => {
    const records = [vpass(1111, '初めての店', 7, 1), mail()]
    ingestNotifications(records)
    parseCardNotification.mockClear()
    ingestNotifications([vpass(2222, '次の店', 7, 40), ...records])
    expect(parseCardNotification).toHaveBeenCalledTimes(1)
  })
})

it('さばいた記録が上限（400 件）を超えても、いま無視した通知は復活しない', () => {
  localStorage.setItem('cc_inbox_handled', JSON.stringify(
    Array.from({ length: 400 }, (_, i) => ({ cardId: 'jcb', amount: 1, at: i }))))
  const records = [vpass(1320, 'スシロー', 12, 12)]
  ingestNotifications(records)
  dismissDraft(loadInbox()[0].id)
  expect(ingestNotifications(records).inbox).toEqual([])
})

describe('支払い元の設定を変えたあとの読み直し', () => {
  const GOLD = { name: '三井住友ゴールドVISA(NL)', cutoffDay: 0, paymentDay: 26, color: '#123456' }
  // 同じ文面が、短縮名の長く一致するこちらに読まれるようになる
  const addCard = () => saveCards([...CARD_LIST, { ...GOLD, id: 'x1', shortName: '三井住友ゴールド' }])
  const recreateVisa = () =>
    saveCards([...CARD_LIST.filter((c) => c.id !== 'smbc'), { ...GOLD, id: 'x2', shortName: 'VISA' }])
  const wallet = () => gpay(1320, 12, 14, '三井住友ゴールドVISA(NL)')
  const records = () => [vpass(1320, 'スシロー', 12, 12)]
  const handled = () => JSON.parse(localStorage.getItem('cc_inbox_handled'))

  it.each([['カードを足した', addCard], ['カードを作り直した', recreateVisa]])('登録した通知は復活しない（%s）', (_name, change) => {
    ingestNotifications(records())
    acceptDraft(loadInbox()[0].id)
    change()
    expect(ingestNotifications(records()).inbox).toEqual([])
  })

  it('まとめた通知は、どちらから読んでも復活しない', () => {
    const both = [wallet(), ...records()]
    ingestNotifications(both)
    dismissDraft(loadInbox()[0].id)
    addCard()
    expect(ingestNotifications(both).inbox).toEqual([])
  })

  it('さばいた後に届いた同じ買い物の通知も復活しない', () => {
    ingestNotifications(records())
    dismissDraft(loadInbox()[0].id)
    ingestNotifications([wallet(), ...records()])
    addCard()
    expect(ingestNotifications([wallet(), ...records()]).inbox).toEqual([])
  })

  it('未処理の下書きは増やさず、支払い元だけ新しくする', () => {
    ingestNotifications(records())
    const [before] = loadInbox()
    addCard()
    expect(ingestNotifications(records())).toMatchObject({ added: 0, changed: true })
    expect(loadInbox()).toEqual([{ ...before, cardId: 'x1' }])
    expect(ingestNotifications(records()).changed).toBe(false)
  })

  it('支払い元が決まらずに見送った通知は、カードを足すと拾える', () => {
    const unknown = [gpay(1320, 12, 14, 'ZZZカード')]
    expect(ingestNotifications(unknown).inbox).toEqual([])
    saveCards([...CARD_LIST, { ...GOLD, id: 'zzz', name: 'ZZZカード', shortName: 'ZZZ' }])
    expect(ingestNotifications(unknown).inbox).toMatchObject([{ cardId: 'zzz', amount: 1320 }])
  })

  it('まとめた通知の支払い元が食い違っても、読むたびに入れ替わらない', () => {
    const both = [gpay(1320, 12, 14, 'VISA'), ...records()]
    ingestNotifications(both)
    addCard()
    ingestNotifications(both)
    expect(loadInbox()).toHaveLength(1)
    expect(ingestNotifications(both).changed).toBe(false)
  })

  it('鍵の無い古い記録も今までどおり見分け、読み直したときに鍵が付く', () => {
    ingestNotifications(records())
    dismissDraft(loadInbox()[0].id)
    localStorage.setItem('cc_inbox_handled', JSON.stringify(handled().map(({ cardId, amount, at }) => ({ cardId, amount, at }))))
    const version = getDataVersion()
    expect(ingestNotifications(records()).inbox).toEqual([])
    expect(getDataVersion()).toBe(version)
    addCard()
    expect(ingestNotifications(records()).inbox).toEqual([])
  })

  it('さばいた記録は 400 件まで', () => {
    localStorage.setItem('cc_inbox_handled', JSON.stringify(
      Array.from({ length: 400 }, (_, i) => ({ cardId: 'jcb', amount: 1, at: i }))))
    ingestNotifications(records())
    dismissDraft(loadInbox()[0].id)
    expect(handled()).toHaveLength(400)
    expect(handled()[0]).toMatchObject({ cardId: 'smbc', amount: 1320 })
  })
})
