package io.github.hyeon0208.firstcome.support.web

import jakarta.servlet.FilterChain
import jakarta.servlet.http.HttpServletRequest
import jakarta.servlet.http.HttpServletResponse
import org.springframework.http.HttpHeaders
import org.springframework.stereotype.Component
import org.springframework.web.filter.OncePerRequestFilter

// API 응답을 브라우저가 저장하지 않게 한다. 회차 번호를 주소가 아니라 머리글(X-Practice-Run)로 보내므로 주소가 회차마다 같다.
// Chrome은 410을 캐시 머리글이 없어도 오래 저장해, 지난 회차의 410(세션 만료)을 새 회차에 그대로 돌려줬다(2026-12-01).
@Component
class NoStoreFilter : OncePerRequestFilter() {
    override fun shouldNotFilter(request: HttpServletRequest): Boolean = !request.requestURI.startsWith("/api/")

    override fun doFilterInternal(request: HttpServletRequest, response: HttpServletResponse, filterChain: FilterChain) {
        response.setHeader(HttpHeaders.CACHE_CONTROL, "no-store")
        filterChain.doFilter(request, response)
    }
}
