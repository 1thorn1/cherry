package com.cherry.common;

public class AttachmentNotFoundException extends RuntimeException {
    public AttachmentNotFoundException() {
        super("해당 파일을 찾을 수 없습니다");
    }
}
