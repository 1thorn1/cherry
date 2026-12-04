package com.cherry.attachment;

import com.cherry.common.InvalidFileException;
import com.cherry.common.ProjectNotFoundException;
import com.cherry.project.Milestone;
import com.cherry.project.MilestoneRepository;
import com.cherry.project.Project;
import com.cherry.project.ProjectRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.core.MethodParameter;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.bind.support.WebDataBinderFactory;
import org.springframework.web.context.request.NativeWebRequest;
import org.springframework.web.method.support.HandlerMethodArgumentResolver;
import org.springframework.web.method.support.ModelAndViewContainer;
import com.cherry.auth.CurrentUserId;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

class AttachmentServiceTest {
    @TempDir Path dir;
    private final AttachmentRepository attachments = mock(AttachmentRepository.class);
    private final ProjectRepository projects = mock(ProjectRepository.class);
    private final MilestoneRepository milestones = mock(MilestoneRepository.class);
    private AttachmentService service;

    @BeforeEach
    void setUp() {
        service = new AttachmentService(attachments, projects, milestones);
        ReflectionTestUtils.setField(service, "attachmentDir", dir.toString());
        when(projects.findByIdAndUserIdAndDeletedAtIsNull(5L, 1L)).thenReturn(Optional.of(mock(Project.class)));
        when(milestones.findByIdAndProjectId(9L, 5L)).thenReturn(Optional.of(mock(Milestone.class)));
        when(attachments.save(any())).thenAnswer((inv) -> inv.getArgument(0));
    }

    @Test
    void 파일_이름에서_경로를_떼어낸다() {
        assertEquals("passwd", AttachmentService.displayName("../../etc/passwd"));
        assertEquals("보고서.pdf", AttachmentService.displayName("C:\\Users\\me\\보고서.pdf"));
        assertEquals("파일", AttachmentService.displayName("  "));
        assertEquals("파일", AttachmentService.displayName(null));
        assertEquals(255, AttachmentService.displayName("a".repeat(300)).length());
    }

    @Test
    void 올린_파일은_무작위_이름으로_첨부_폴더에_저장된다() throws Exception {
        var file = new MockMultipartFile("file", "../회의록.pdf", "application/pdf", "pdf-bytes".getBytes());
        var res = service.upload(1L, 5L, 9L, file);
        assertEquals("회의록.pdf", res.name());
        try (var files = Files.list(dir)) {
            Path stored = files.findFirst().orElseThrow();
            assertFalse(stored.getFileName().toString().contains("회의록")); // 사용자 이름은 경로에 안 쓴다
            assertEquals("pdf-bytes", Files.readString(stored));
        }
    }

    @Test
    void 남의_프로젝트와_20MB_넘는_파일은_막는다() {
        var small = new MockMultipartFile("file", "a.txt", "text/plain", "x".getBytes());
        assertThrows(ProjectNotFoundException.class, () -> service.upload(2L, 5L, 9L, small)); // 다른 사용자
        var big = new MockMultipartFile("file", "big.bin", "application/octet-stream", new byte[(int) AttachmentService.MAX_SIZE + 1]);
        assertThrows(InvalidFileException.class, () -> service.upload(1L, 5L, 9L, big));
    }

    @Test
    void 이미지는_바로_보여주고_html은_무조건_내려받기로_보낸다() throws Exception {
        Files.writeString(dir.resolve("img"), "png");
        Files.writeString(dir.resolve("page"), "<script>alert(1)</script>");
        when(attachments.findByIdAndUserIdAndDeletedAtIsNull(1L, 1L))
                .thenReturn(Optional.of(Attachment.create(1L, 5L, 9L, "사진.png", "img", "image/png", 3)));
        when(attachments.findByIdAndUserIdAndDeletedAtIsNull(2L, 1L))
                .thenReturn(Optional.of(Attachment.create(1L, 5L, 9L, "x.html", "page", "text/html", 25)));
        MockMvc mvc = MockMvcBuilders.standaloneSetup(new AttachmentController(service))
                .setCustomArgumentResolvers(new FixedUser(1L)).build();

        mvc.perform(get("/api/attachments/1")).andExpect(status().isOk())
                .andExpect(header().string("Content-Type", "image/png"))
                .andExpect(header().string("Content-Disposition", org.hamcrest.Matchers.startsWith("inline")))
                .andExpect(header().string("X-Content-Type-Options", "nosniff"));
        mvc.perform(get("/api/attachments/2")).andExpect(status().isOk())
                .andExpect(header().string("Content-Type", "application/octet-stream"))
                .andExpect(header().string("Content-Disposition", org.hamcrest.Matchers.startsWith("attachment")));
    }

    // 로그인 대신 사용자 번호를 고정으로 넣는다 (컨트롤러 로직만 보려고)
    record FixedUser(Long id) implements HandlerMethodArgumentResolver {
        public boolean supportsParameter(MethodParameter p) { return p.hasParameterAnnotation(CurrentUserId.class); }
        public Object resolveArgument(MethodParameter p, ModelAndViewContainer m, NativeWebRequest r, WebDataBinderFactory f) { return id; }
    }
}
