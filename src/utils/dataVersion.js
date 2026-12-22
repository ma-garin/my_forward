/**
 * 保存が起きるたびに増える版数（メモリ上のみ）。
 *
 * タブは「前回描画したときから版数が変わっていれば作り直す」ことで、変更が
 * ないときの作り直し（＝切替のもたつき）を避ける。
 *
 * ccStorage と finance の両方が使うので、どちらにも依存しない場所に置く。
 */

let dataVersion = 0

export const getDataVersion = () => dataVersion
export const bumpDataVersion = () => { dataVersion += 1 }
