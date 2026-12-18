; ReDune Game-tab self test (COM). Mode 13h + int 33h mouse + int 16h keys + OPL tone + file write
; + reading a file from a sub-folder (where the game keeps its voices).
; Build: nasm -f bin -o DNCDPRG.EXE selftest.asm  (a COM image; DOS runs it despite the .EXE name)
; Used by test/game-smoke.cjs to check the Game tab without the real game.
org 100h
start:
    mov ax, 0013h
    int 10h
    xor ax, ax
    int 33h                 ; reset mouse driver
    ; palette bar: rows 0..9, x = colour 0..255
    push 0A000h
    pop es
    xor di, di
    mov dx, 10
.bar_row:
    xor ax, ax
    mov cx, 256
.bar_px:
    stosb
    inc al
    loop .bar_px
    add di, 320-256
    dec dx
    jnz .bar_row
    ; OPL2 tone on channel 0 (~440 Hz)
    mov si, opl_regs
.opl:
    lodsw                   ; al = reg, ah = value
    cmp al, 0FFh
    je .opl_done
    call opl_write
    jmp .opl
.opl_done:
    ; write TEST.SAV
    mov ah, 3Ch
    xor cx, cx
    mov dx, fname
    int 21h
    jc .loop
    mov bx, ax
    mov ah, 40h
    mov cx, msg_len
    mov dx, msg
    int 21h
    mov ah, 3Eh
    int 21h
    ; open PA\HELLO.VOC (a voice-style sub-folder): green square at (300,12) if found, red if not
    mov ax, 3D00h
    mov dx, subname
    int 21h
    mov al, 2
    jnc .sub_ok
    mov al, 4
.sub_ok:
    mov di, 12*320+300
    mov bp, 10
.sub_row:
    push di
    mov cx, 10
    rep stosb
    pop di
    add di, 320
    dec bp
    jnz .sub_row
.loop:
    mov ax, 3
    int 33h                 ; bx = buttons, cx = x (0..639), dx = y
    ; button indicator 20x20 at (300,170): colour 40 + buttons*8
    mov al, bl
    shl al, 3
    add al, 40
    mov di, 170*320+300
    mov bp, 20
.ind_row:
    push di
    mov cx, 20
    rep stosb
    pop di
    add di, 320
    dec bp
    jnz .ind_row
    ; 3x3 white box at (x/2, y)
    mov ax, 3
    int 33h
    shr cx, 1
    cmp dx, 196
    jbe .y_ok
    mov dx, 196
.y_ok:
    cmp cx, 316
    jbe .x_ok
    mov cx, 316
.x_ok:
    mov ax, dx
    mov bx, 320
    mul bx
    add ax, cx
    mov di, ax
    mov al, 15
    mov bp, 3
.box_row:
    push di
    mov cx, 3
    rep stosb
    pop di
    add di, 320
    dec bp
    jnz .box_row
    ; keyboard: show the last scancode as a bar on rows 190..194 (length = scancode*2)
    mov ah, 1
    int 16h
    jz .vsync
    xor ah, ah
    int 16h
    cmp ah, 1               ; Esc quits
    je .quit
    mov bl, ah
    mov di, 190*320
    mov bp, 5
.key_row:
    push di
    xor al, al
    mov cx, 256
    rep stosb               ; clear
    pop di
    push di
    xor ch, ch
    mov cl, bl
    shl cx, 1
    mov al, 12
    rep stosb
    pop di
    add di, 320
    dec bp
    jnz .key_row
.vsync:
    mov dx, 3DAh
.vs1:
    in al, dx
    test al, 8
    jnz .vs1
.vs2:
    in al, dx
    test al, 8
    jz .vs2
    jmp .loop
.quit:
    mov ax, 0003h
    int 10h
    int 20h

opl_write:                  ; al = reg, ah = value
    push cx
    push dx
    mov dx, 388h
    out dx, al
    mov cx, 6
.d1: in al, dx
    loop .d1
    inc dx
    mov al, ah
    out dx, al
    dec dx
    mov cx, 35
.d2: in al, dx
    loop .d2
    pop dx
    pop cx
    ret

opl_regs:
    db 01h, 20h,  20h, 01h,  40h, 10h,  60h, 0F0h,  80h, 77h
    db 23h, 01h,  43h, 00h,  63h, 0F0h,  83h, 77h,  0C0h, 00h
    db 0A0h, 41h, 0B0h, 32h
    db 0FFh, 0
fname: db "TEST.SAV", 0
subname: db "PA\HELLO.VOC", 0
msg: db "REDUNE-OK"
msg_len equ $ - msg
