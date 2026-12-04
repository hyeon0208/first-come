import { waitFor } from '@testing-library/react'

// 열린 <dialog>가 생길 때까지 기다려 돌려준다. 닫힌 대화상자도 내용은 문서에 있으므로 열렸는지는 open 속성으로 본다.
// 대화상자 안 버튼을 findByRole로 기다리면, 열리기 전에 실패하는 역할 질의가 매번 무거워 화면이 열리는 것을 늦춘다(느린 CI에서 1초를 넘김).
export function findOpenDialog(): Promise<HTMLElement> {
  return waitFor(() => {
    const dialog = document.querySelector<HTMLElement>('dialog[open]')
    if (!dialog) throw new Error('열린 대화상자가 없다')
    return dialog
  })
}
