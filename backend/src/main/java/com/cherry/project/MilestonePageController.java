package com.cherry.project;

import com.cherry.auth.CurrentUserId;
import com.cherry.project.dto.MilestonePageResponse;
import com.cherry.project.dto.MilestonePageUpdateRequest;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/projects/{projectId}/milestones/{milestoneId}/page")
@RequiredArgsConstructor
public class MilestonePageController {

    private final MilestonePageService milestonePageService;

    @GetMapping
    public MilestonePageResponse get(@CurrentUserId Long userId, @PathVariable Long projectId, @PathVariable Long milestoneId) {
        return milestonePageService.get(userId, projectId, milestoneId);
    }

    @PutMapping
    public MilestonePageResponse save(@CurrentUserId Long userId, @PathVariable Long projectId, @PathVariable Long milestoneId,
                                      @Valid @RequestBody MilestonePageUpdateRequest request) {
        return milestonePageService.save(userId, projectId, milestoneId, request.body());
    }
}
